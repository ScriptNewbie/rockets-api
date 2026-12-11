import {
  GraphQLError,
  Kind,
  type FieldNode,
  type SelectionSetNode,
  type ValidationContext,
  type ValidationRule,
} from 'graphql';

const COLLECTION_FIELDS = new Set([
  'launches',
  'companies',
  'vehicles',
  'locations',
  'pads',
  'missions',
  'tags',
]);

const HYDRATED_NESTED_FIELDS = new Set([
  'active',
  'country',
  'coordinates',
  'utcOffset',
  'pads',
  'company',
  'launch',
]);

function extractLimitArgument(field: FieldNode): number | null {
  for (const arg of field.arguments ?? []) {
    if (arg.name.value === 'limit' && arg.value.kind === Kind.INT) {
      return Number.parseInt(arg.value.value, 10);
    }
    if (arg.name.value === 'filter' && arg.value.kind === Kind.OBJECT) {
      for (const objectField of arg.value.fields) {
        if (
          objectField.name.value === 'limit' &&
          objectField.value.kind === Kind.INT
        ) {
          return Number.parseInt(objectField.value.value, 10);
        }
      }
    }
  }
  return null;
}

function measureSelectionDepth(
  context: ValidationContext,
  selectionSet: SelectionSetNode | undefined,
  currentDepth: number,
  visitedFragments: ReadonlySet<string>,
): number {
  if (!selectionSet) {
    return currentDepth;
  }

  let maxSeen = currentDepth;
  for (const selection of selectionSet.selections) {
    if (selection.kind === Kind.FIELD) {
      if (selection.name.value.startsWith('__')) {
        continue;
      }
      const nextDepth = currentDepth + 1;
      const childMax = measureSelectionDepth(
        context,
        selection.selectionSet,
        nextDepth,
        visitedFragments,
      );
      if (childMax > maxSeen) {
        maxSeen = childMax;
      }
    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
      const childMax = measureSelectionDepth(
        context,
        selection.selectionSet,
        currentDepth,
        visitedFragments,
      );
      if (childMax > maxSeen) {
        maxSeen = childMax;
      }
    } else if (selection.kind === Kind.FRAGMENT_SPREAD) {
      const fragmentName = selection.name.value;
      if (visitedFragments.has(fragmentName)) {
        continue;
      }
      const fragment = context.getFragment(fragmentName);
      if (!fragment) {
        continue;
      }
      const nextVisited = new Set(visitedFragments);
      nextVisited.add(fragmentName);
      const childMax = measureSelectionDepth(
        context,
        fragment.selectionSet,
        currentDepth,
        nextVisited,
      );
      if (childMax > maxSeen) {
        maxSeen = childMax;
      }
    }
  }

  return maxSeen;
}

function countAliasesInSelectionSet(
  context: ValidationContext,
  selectionSet: SelectionSetNode | undefined,
  visitedFragments: ReadonlySet<string>,
): number {
  if (!selectionSet) {
    return 0;
  }

  let count = 0;
  for (const selection of selectionSet.selections) {
    if (selection.kind === Kind.FIELD) {
      if (selection.name.value.startsWith('__')) {
        continue;
      }
      if (selection.alias) {
        count += 1;
      }
      count += countAliasesInSelectionSet(
        context,
        selection.selectionSet,
        visitedFragments,
      );
    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
      count += countAliasesInSelectionSet(
        context,
        selection.selectionSet,
        visitedFragments,
      );
    } else if (selection.kind === Kind.FRAGMENT_SPREAD) {
      const fragmentName = selection.name.value;
      if (visitedFragments.has(fragmentName)) {
        continue;
      }
      const fragment = context.getFragment(fragmentName);
      if (!fragment) {
        continue;
      }
      const nextVisited = new Set(visitedFragments);
      nextVisited.add(fragmentName);
      count += countAliasesInSelectionSet(
        context,
        fragment.selectionSet,
        nextVisited,
      );
    }
  }

  return count;
}

function calculateSelectionComplexity(
  context: ValidationContext,
  selectionSet: SelectionSetNode | undefined,
  isNested: boolean,
  visitedFragments: ReadonlySet<string>,
): number {
  if (!selectionSet) {
    return 0;
  }

  let total = 0;
  for (const selection of selectionSet.selections) {
    if (selection.kind === Kind.FIELD) {
      const fieldName = selection.name.value;
      if (fieldName.startsWith('__')) {
        continue;
      }

      const childComplexity = calculateSelectionComplexity(
        context,
        selection.selectionSet,
        true,
        visitedFragments,
      );

      if (isNested && HYDRATED_NESTED_FIELDS.has(fieldName)) {
        total += 3 + childComplexity;
      } else if (COLLECTION_FIELDS.has(fieldName)) {
        const explicitLimit = extractLimitArgument(selection);
        const multiplier =
          explicitLimit !== null &&
          Number.isFinite(explicitLimit) &&
          explicitLimit > 0
            ? Math.max(1, Math.ceil(Math.min(explicitLimit, 25) / 10))
            : 1;
        const baseCost = isNested ? 10 : 5;
        total += baseCost + childComplexity * multiplier;
      } else {
        total += 1 + childComplexity;
      }
    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
      total += calculateSelectionComplexity(
        context,
        selection.selectionSet,
        isNested,
        visitedFragments,
      );
    } else if (selection.kind === Kind.FRAGMENT_SPREAD) {
      const fragmentName = selection.name.value;
      if (visitedFragments.has(fragmentName)) {
        continue;
      }
      const fragment = context.getFragment(fragmentName);
      if (!fragment) {
        continue;
      }
      const nextVisited = new Set(visitedFragments);
      nextVisited.add(fragmentName);
      total += calculateSelectionComplexity(
        context,
        fragment.selectionSet,
        isNested,
        nextVisited,
      );
    }
  }

  return total;
}

/**
 * Limits maximum field nesting depth per GraphQL operation while allowing introspection queries.
 */
export function createMaxDepthRule(maxDepth: number): ValidationRule {
  return (context: ValidationContext) => ({
    OperationDefinition(operation) {
      const depth = measureSelectionDepth(
        context,
        operation.selectionSet,
        0,
        new Set(),
      );
      if (depth > maxDepth) {
        context.reportError(
          new GraphQLError(
            `Query depth of ${depth} exceeds the maximum allowed depth of ${maxDepth}.`,
            {
              nodes: [operation],
              extensions: { code: 'BAD_USER_INPUT' },
            },
          ),
        );
      }
    },
  });
}

/**
 * Limits total aliased fields per GraphQL operation to prevent batched alias amplification.
 */
export function createMaxAliasesRule(maxAliases: number): ValidationRule {
  return (context: ValidationContext) => ({
    OperationDefinition(operation) {
      const aliases = countAliasesInSelectionSet(
        context,
        operation.selectionSet,
        new Set(),
      );
      if (aliases > maxAliases) {
        context.reportError(
          new GraphQLError(
            `Query uses ${aliases} field aliases, which exceeds the maximum allowed ${maxAliases}.`,
            {
              nodes: [operation],
              extensions: { code: 'BAD_USER_INPUT' },
            },
          ),
        );
      }
    },
  });
}

/**
 * Limits estimated resolver complexity per GraphQL operation based on collection limits and DataLoader hydrations.
 */
export function createMaxComplexityRule(
  maxComplexity: number,
): ValidationRule {
  return (context: ValidationContext) => ({
    OperationDefinition(operation) {
      const complexity = calculateSelectionComplexity(
        context,
        operation.selectionSet,
        false,
        new Set(),
      );
      if (complexity > maxComplexity) {
        context.reportError(
          new GraphQLError(
            `Query complexity of ${complexity} exceeds the maximum allowed complexity of ${maxComplexity}.`,
            {
              nodes: [operation],
              extensions: { code: 'BAD_USER_INPUT' },
            },
          ),
        );
      }
    },
  });
}
