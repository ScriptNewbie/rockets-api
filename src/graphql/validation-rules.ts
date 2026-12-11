import type { ApolloServerPlugin } from '@apollo/server';
import {
  type ArgumentNode,
  type DocumentNode,
  type FieldNode,
  type FragmentDefinitionNode,
  GraphQLError,
  type GraphQLOutputType,
  type GraphQLSchema,
  Kind,
  type OperationDefinitionNode,
  type SelectionSetNode,
  type ValidationContext,
  type ValidationRule,
  type ValueNode,
} from 'graphql';
import type { GraphQLContext } from './graphql.context.js';

const DEFAULT_COLLECTION_LIMIT = 25;
const MAX_COLLECTION_LIMIT = 25;
const EMBEDDED_LIST_MULTIPLIER = 3;

const ROOT_COLLECTION_FIELDS = new Set([
  'launches',
  'companies',
  'vehicles',
  'locations',
  'pads',
  'missions',
  'tags',
]);

const ROOT_SINGLE_FIELDS = new Set([
  'launch',
  'company',
  'vehicle',
  'location',
  'pad',
  'mission',
  'tag',
]);

const NESTED_COLLECTION_PARENTS = new Map<string, ReadonlySet<string>>([
  ['Company', new Set(['launches', 'vehicles'])],
  ['Vehicle', new Set(['launches'])],
  ['Location', new Set(['launches'])],
  ['Pad', new Set(['launches'])],
  ['Tag', new Set(['launches'])],
]);

const EMBEDDED_LIST_FIELDS = new Map<string, ReadonlySet<string>>([
  ['Launch', new Set(['missions', 'tags'])],
]);

interface HydrationGroupSpec {
  group: string;
  multiplier: number;
}

function getHydrationGroup(
  parentTypeName: string | undefined,
  fieldName: string,
): HydrationGroupSpec | null {
  switch (parentTypeName) {
    case 'Company':
      if (fieldName === 'active' || fieldName === 'country') {
        return { group: 'companyById', multiplier: 2 };
      }
      return null;
    case 'Vehicle':
      if (fieldName === 'company') {
        return { group: 'vehicle.companyById', multiplier: 2 };
      }
      return null;
    case 'Location':
      if (
        fieldName === 'coordinates' ||
        fieldName === 'utcOffset' ||
        fieldName === 'pads'
      ) {
        return { group: 'locationById', multiplier: 2 };
      }
      return null;
    case 'Mission':
      if (fieldName === 'company') {
        return { group: 'missionById', multiplier: 2 };
      }
      if (fieldName === 'launch') {
        return { group: 'launchById', multiplier: 5 };
      }
      return null;
    default:
      return null;
  }
}

function resolveValueNode(
  valueNode: ValueNode,
  operation: OperationDefinitionNode | undefined,
  variables: Readonly<Record<string, unknown>> | undefined,
): unknown {
  switch (valueNode.kind) {
    case Kind.INT:
      return Number.parseInt(valueNode.value, 10);
    case Kind.FLOAT:
      return Number.parseFloat(valueNode.value);
    case Kind.STRING:
    case Kind.BOOLEAN:
    case Kind.ENUM:
      return valueNode.value;
    case Kind.NULL:
      return null;
    case Kind.VARIABLE: {
      const varName = valueNode.name.value;
      if (
        variables &&
        Object.prototype.hasOwnProperty.call(variables, varName) &&
        variables[varName] !== undefined
      ) {
        return variables[varName];
      }
      const varDef = operation?.variableDefinitions?.find(
        (def) => def.variable.name.value === varName,
      );
      if (varDef?.defaultValue) {
        return resolveValueNode(varDef.defaultValue, operation, variables);
      }
      return undefined;
    }
    case Kind.OBJECT: {
      const obj: Record<string, unknown> = {};
      for (const field of valueNode.fields) {
        obj[field.name.value] = resolveValueNode(
          field.value,
          operation,
          variables,
        );
      }
      return obj;
    }
    case Kind.LIST:
      return valueNode.values.map((item) =>
        resolveValueNode(item, operation, variables),
      );
    default:
      return undefined;
  }
}

function clampLimit(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  return Math.min(MAX_COLLECTION_LIMIT, Math.max(1, Math.trunc(value)));
}

function extractEffectiveLimit(
  field: FieldNode,
  operation: OperationDefinitionNode | undefined,
  variables: Readonly<Record<string, unknown>> | undefined,
): number {
  const args: readonly ArgumentNode[] = field.arguments ?? [];
  for (const arg of args) {
    if (arg.name.value === 'limit') {
      const resolved = resolveValueNode(arg.value, operation, variables);
      const clamped = clampLimit(resolved);
      return clamped ?? DEFAULT_COLLECTION_LIMIT;
    }
    if (arg.name.value === 'filter') {
      const resolved = resolveValueNode(arg.value, operation, variables);
      if (
        resolved &&
        typeof resolved === 'object' &&
        !Array.isArray(resolved)
      ) {
        const clamped = clampLimit((resolved as Record<string, unknown>).limit);
        if (clamped !== null) {
          return clamped;
        }
      }
    }
  }
  return DEFAULT_COLLECTION_LIMIT;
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

function collectFragments(
  document: DocumentNode,
): Map<string, FragmentDefinitionNode> {
  const fragments = new Map<string, FragmentDefinitionNode>();
  for (const def of document.definitions) {
    if (def.kind === Kind.FRAGMENT_DEFINITION) {
      fragments.set(def.name.value, def);
    }
  }
  return fragments;
}

function unwrapOutputType(type: GraphQLOutputType | undefined):
  | {
      name?: string;
      getFields?: () => Record<string, { type: GraphQLOutputType }>;
    }
  | undefined {
  let current: unknown = type;
  while (
    current &&
    typeof current === 'object' &&
    'ofType' in current &&
    current.ofType
  ) {
    current = current.ofType;
  }
  return current as
    | {
        name?: string;
        getFields?: () => Record<string, { type: GraphQLOutputType }>;
      }
    | undefined;
}

function calculateSelectionComplexity(
  schema: GraphQLSchema,
  fragments: ReadonlyMap<string, FragmentDefinitionNode>,
  operation: OperationDefinitionNode,
  variables: Readonly<Record<string, unknown>> | undefined,
  selectionSet: SelectionSetNode | undefined,
  parentType: GraphQLOutputType | undefined,
  parentFactor: number,
  chargedHydrations: Set<string>,
  visitedFragments: ReadonlySet<string>,
): number {
  if (!selectionSet) {
    return 0;
  }

  const namedParentType = unwrapOutputType(parentType);
  const parentTypeName = namedParentType?.name;
  const fieldMap =
    typeof namedParentType?.getFields === 'function'
      ? namedParentType.getFields()
      : undefined;

  let total = 0;
  for (const selection of selectionSet.selections) {
    if (selection.kind === Kind.FIELD) {
      const fieldName = selection.name.value;
      if (fieldName.startsWith('__')) {
        continue;
      }

      const childType = fieldMap?.[fieldName]?.type;
      let fieldCost = 1;
      let childFactor = parentFactor;

      if (parentTypeName === 'Query' || !parentTypeName) {
        if (ROOT_COLLECTION_FIELDS.has(fieldName)) {
          fieldCost = 5;
          childFactor = extractEffectiveLimit(selection, operation, variables);
        } else if (ROOT_SINGLE_FIELDS.has(fieldName)) {
          fieldCost = 5;
          childFactor = 1;
        }
      } else if (NESTED_COLLECTION_PARENTS.get(parentTypeName)?.has(fieldName)) {
        fieldCost = parentFactor * 5;
        childFactor =
          parentFactor * extractEffectiveLimit(selection, operation, variables);
      } else if (EMBEDDED_LIST_FIELDS.get(parentTypeName)?.has(fieldName)) {
        fieldCost = 1;
        childFactor = parentFactor * EMBEDDED_LIST_MULTIPLIER;
      } else {
        const hydration = getHydrationGroup(parentTypeName, fieldName);
        if (hydration && !chargedHydrations.has(hydration.group)) {
          chargedHydrations.add(hydration.group);
          fieldCost = parentFactor * hydration.multiplier;
        }
      }

      const childComplexity = calculateSelectionComplexity(
        schema,
        fragments,
        operation,
        variables,
        selection.selectionSet,
        childType,
        childFactor,
        new Set(),
        visitedFragments,
      );

      total += fieldCost + childComplexity;
    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
      const conditionTypeName = selection.typeCondition?.name.value;
      const fragmentType = conditionTypeName
        ? (schema.getType(conditionTypeName) as GraphQLOutputType | undefined)
        : parentType;

      total += calculateSelectionComplexity(
        schema,
        fragments,
        operation,
        variables,
        selection.selectionSet,
        fragmentType,
        parentFactor,
        chargedHydrations,
        visitedFragments,
      );
    } else if (selection.kind === Kind.FRAGMENT_SPREAD) {
      const fragmentName = selection.name.value;
      if (visitedFragments.has(fragmentName)) {
        continue;
      }
      const fragment = fragments.get(fragmentName);
      if (!fragment) {
        continue;
      }
      const fragmentType = schema.getType(fragment.typeCondition.name.value) as
        | GraphQLOutputType
        | undefined;
      const nextVisited = new Set(visitedFragments);
      nextVisited.add(fragmentName);
      total += calculateSelectionComplexity(
        schema,
        fragments,
        operation,
        variables,
        fragment.selectionSet,
        fragmentType ?? parentType,
        parentFactor,
        chargedHydrations,
        nextVisited,
      );
    }
  }

  return total;
}

/**
 * Computes schema- and variable-aware query complexity for an executable GraphQL operation.
 */
export function calculateOperationComplexity(
  schema: GraphQLSchema,
  document: DocumentNode,
  operation: OperationDefinitionNode,
  variables?: Readonly<Record<string, unknown>>,
): number {
  const fragments = collectFragments(document);
  return calculateSelectionComplexity(
    schema,
    fragments,
    operation,
    variables,
    operation.selectionSet,
    schema.getQueryType() ?? undefined,
    1,
    new Set(),
    new Set(),
  );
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
 * Limits estimated resolver complexity per GraphQL operation using schema types,
 * default limits, and actual GraphQL variables via an Apollo request lifecycle plugin.
 */
export function createMaxComplexityPlugin(
  maxComplexity: number,
): ApolloServerPlugin<GraphQLContext> {
  return {
    async requestDidStart() {
      return {
        async didResolveOperation(requestContext) {
          if (!requestContext.operation || !requestContext.document) {
            return;
          }
          const complexity = calculateOperationComplexity(
            requestContext.schema,
            requestContext.document,
            requestContext.operation,
            requestContext.request.variables,
          );
          if (complexity > maxComplexity) {
            throw new GraphQLError(
              `Query complexity of ${complexity} exceeds the maximum allowed complexity of ${maxComplexity}.`,
              {
                nodes: [requestContext.operation],
                extensions: {
                  code: 'GRAPHQL_VALIDATION_FAILED',
                  http: { status: 400 },
                },
              },
            );
          }
        },
      };
    },
  };
}

/**
 * Limits estimated resolver complexity per GraphQL operation during static GraphQL validation.
 */
export function createMaxComplexityRule(
  maxComplexity: number,
): ValidationRule {
  return (context: ValidationContext) => ({
    OperationDefinition(operation) {
      const complexity = calculateOperationComplexity(
        context.getSchema(),
        context.getDocument(),
        operation,
        undefined,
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
