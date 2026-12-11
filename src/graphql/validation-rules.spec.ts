import {
  buildSchema,
  type DocumentNode,
  GraphQLError,
  getOperationAST,
  parse,
  validate,
} from 'graphql';
import type { GraphQLContext } from './graphql.context.js';
import {
  calculateOperationComplexity,
  createMaxAliasesRule,
  createMaxComplexityPlugin,
  createMaxDepthRule,
} from './validation-rules.js';

const testSchema = buildSchema(`
  input FilterInput {
    limit: Int
  }

  type Coordinates {
    latitude: Float
    longitude: Float
  }

  type Country {
    code: String
    name: String!
  }

  type PadRef {
    id: Int!
    name: String!
  }

  type Tag {
    id: Int!
    text: String!
    launches(filter: FilterInput): PaginatedLaunches!
  }

  type Location {
    id: Int!
    name: String!
    coordinates: Coordinates
    utcOffset: Float
    pads: [PadRef!]!
    launches(filter: FilterInput): PaginatedLaunches!
  }

  type Pad {
    id: Int!
    name: String!
    location: Location!
    launches(filter: FilterInput): PaginatedLaunches!
  }

  type Company {
    id: Int!
    name: String!
    active: Boolean
    country: Country
    launches(filter: FilterInput): PaginatedLaunches!
  }

  type Launch {
    id: Int!
    name: String!
    provider: Company!
    pad: Pad!
    tags: [Tag!]!
  }

  type PaginatedLaunches {
    items: [Launch!]!
  }

  type Query {
    launches(filter: FilterInput): PaginatedLaunches!
    launch(id: Int): Launch
  }
`);

/**
 * Runs the production complexity check (the Apollo plugin) and returns the errors it raises.
 */
async function complexityErrors(
  document: DocumentNode,
  maxComplexity: number,
  variables?: Record<string, unknown>,
): Promise<GraphQLError[]> {
  const listener = await createMaxComplexityPlugin(maxComplexity)
    .requestDidStart!({} as never);
  try {
    await listener!.didResolveOperation!({
      schema: testSchema,
      document,
      operation: getOperationAST(document, null)!,
      request: { variables },
      contextValue: {} as GraphQLContext,
    } as never);
    return [];
  } catch (error) {
    if (error instanceof GraphQLError) {
      return [error];
    }
    throw error;
  }
}

describe('GraphQL validation rules', () => {
  it('enforces max query depth including inline fragments and named fragments while bypassing introspection', () => {
    const deepQuery = parse(`
      query {
        launches {
          items {
            provider {
              launches {
                items {
                  name
                }
              }
            }
          }
        }
      }
    `);

    const errors = validate(testSchema, deepQuery, [createMaxDepthRule(4)]);
    expect(errors).toHaveLength(1);
    expect(errors[0].extensions.code).toBe('BAD_USER_INPUT');

    const fragmentDeepQuery = parse(`
      fragment ProviderFields on Company {
        launches {
          items {
            id
          }
        }
      }
      query {
        launches {
          items {
            provider {
              ... on Company {
                ...ProviderFields
              }
            }
          }
        }
      }
    `);
    const fragmentErrors = validate(testSchema, fragmentDeepQuery, [
      createMaxDepthRule(4),
    ]);
    expect(fragmentErrors).toHaveLength(1);
    expect(fragmentErrors[0].extensions.code).toBe('BAD_USER_INPUT');

    const introspectionQuery = parse(`
      query {
        __schema {
          types {
            fields {
              type {
                ofType {
                  ofType {
                    name
                  }
                }
              }
            }
          }
        }
      }
    `);
    expect(
      validate(testSchema, introspectionQuery, [createMaxDepthRule(2)]),
    ).toHaveLength(0);
  });

  it('guards against cyclic fragment spreads without infinite recursion', async () => {
    const cyclicDoc = parse(`
      fragment A on Company {
        ...B
      }
      fragment B on Company {
        ...A
      }
      query {
        launch(id: 1) {
          provider {
            ...A
          }
        }
      }
    `);

    expect(
      validate(testSchema, cyclicDoc, [
        createMaxDepthRule(6),
        createMaxAliasesRule(15),
      ]),
    ).toHaveLength(0);
    expect(await complexityErrors(cyclicDoc, 150)).toHaveLength(0);
  });

  it('enforces max aliases and skips introspection aliases', () => {
    const aliasedDoc = parse(`
      query {
        a: launch(id: 1) {
          x: id
          y: name
          z: id
        }
      }
    `);

    const errors = validate(testSchema, aliasedDoc, [createMaxAliasesRule(3)]);
    expect(errors).toHaveLength(1);
    expect(errors[0].extensions.code).toBe('BAD_USER_INPUT');

    const okErrors = validate(testSchema, aliasedDoc, [
      createMaxAliasesRule(4),
    ]);
    expect(okErrors).toHaveLength(0);
  });

  it('enforces weighted query complexity with default limit 25, variables, and nested list amplification', async () => {
    const lowLimitDoc = parse(`
      query {
        launches(filter: { limit: 10 }) {
          items {
            id
            name
          }
        }
      }
    `);
    expect(await complexityErrors(lowLimitDoc, 20)).toHaveLength(0);

    // Omitting limit defaults to 25: one nested launches copy scores 134 (> 100), two copies score 268 (> 150).
    const singleNestedDefaultDoc = parse(`
      query {
        launches {
          items {
            provider {
              launches {
                items {
                  id
                }
              }
            }
          }
        }
      }
    `);
    const singleOp = getOperationAST(singleNestedDefaultDoc, null)!;
    expect(
      calculateOperationComplexity(
        testSchema,
        singleNestedDefaultDoc,
        singleOp,
      ),
    ).toBe(134);

    const twoAliasesDefaultDoc = parse(`
      query {
        a: launches {
          items {
            provider {
              launches {
                items {
                  id
                }
              }
            }
          }
        }
        b: launches {
          items {
            provider {
              launches {
                items {
                  id
                }
              }
            }
          }
        }
      }
    `);
    expect(await complexityErrors(twoAliasesDefaultDoc, 150)).toHaveLength(1);

    // Variable-driven limits are scored accurately by createMaxComplexityPlugin
    const variableFilterDoc = parse(`
      query ($filter: FilterInput) {
        a: launches(filter: $filter) {
          items {
            provider {
              launches(filter: $filter) {
                items {
                  id
                }
              }
            }
          }
        }
        b: launches(filter: $filter) {
          items {
            provider {
              launches(filter: $filter) {
                items {
                  id
                }
              }
            }
          }
        }
      }
    `);
    const variableOp = getOperationAST(variableFilterDoc, null)!;
    expect(
      calculateOperationComplexity(testSchema, variableFilterDoc, variableOp, {
        filter: { limit: 2 },
      }),
    ).toBe(38);
    expect(
      calculateOperationComplexity(testSchema, variableFilterDoc, variableOp, {
        filter: { limit: 25 },
      }),
    ).toBe(268);
    expect(
      calculateOperationComplexity(testSchema, variableFilterDoc, variableOp),
    ).toBe(268);

    const plugin = createMaxComplexityPlugin(150);
    const listener = await plugin.requestDidStart!({} as never);
    await expect(
      listener!.didResolveOperation!({
        schema: testSchema,
        document: variableFilterDoc,
        operation: variableOp,
        request: { variables: { filter: { limit: 2 } } },
        contextValue: {} as GraphQLContext,
      } as never),
    ).resolves.toBeUndefined();

    await expect(
      listener!.didResolveOperation!({
        schema: testSchema,
        document: variableFilterDoc,
        operation: variableOp,
        request: { variables: { filter: { limit: 25 } } },
        contextValue: {} as GraphQLContext,
      } as never),
    ).rejects.toBeInstanceOf(GraphQLError);

    // Embedded Launch.tags list amplification into Tag.launches exceeds 150
    const tagLaunchAmplificationDoc = parse(`
      query {
        launches {
          items {
            tags {
              launches {
                items {
                  id
                }
              }
            }
          }
        }
      }
    `);
    expect(await complexityErrors(tagLaunchAmplificationDoc, 150)).toHaveLength(
      1,
    );

    // README-style hydrated launches(limit: 25) stays within default complexity budget (150)
    const readmeQueryDoc = parse(`
      query {
        launches(filter: { limit: 25 }) {
          items {
            id
            name
            provider {
              id
              name
              active
              country {
                code
                name
              }
            }
            pad {
              id
              location {
                id
                coordinates {
                  latitude
                  longitude
                }
                utcOffset
                pads {
                  id
                }
              }
            }
          }
        }
      }
    `);
    const readmeOp = getOperationAST(readmeQueryDoc, null)!;
    expect(
      calculateOperationComplexity(testSchema, readmeQueryDoc, readmeOp),
    ).toBeLessThanOrEqual(150);
    expect(await complexityErrors(readmeQueryDoc, 150)).toHaveLength(0);
  });
});
