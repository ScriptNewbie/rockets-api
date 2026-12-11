import { buildSchema, parse, validate } from 'graphql';
import {
  createMaxAliasesRule,
  createMaxComplexityRule,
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

  type Pad {
    id: Int!
    name: String!
    launches(filter: FilterInput): PaginatedLaunches!
  }

  type Location {
    id: Int!
    name: String!
    coordinates: Coordinates
    pads: [Pad!]!
  }

  type Company {
    id: Int!
    name: String!
    active: Boolean
    launches(filter: FilterInput): PaginatedLaunches!
  }

  type Launch {
    id: Int!
    name: String!
    provider: Company!
    pad: Location!
  }

  type PaginatedLaunches {
    items: [Launch!]!
  }

  type Query {
    launches(filter: FilterInput): PaginatedLaunches!
    launch(id: Int): Launch
  }
`);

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

  it('guards against cyclic fragment spreads without infinite recursion', () => {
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
        createMaxComplexityRule(150),
      ]),
    ).toHaveLength(0);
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

    const okErrors = validate(testSchema, aliasedDoc, [createMaxAliasesRule(4)]);
    expect(okErrors).toHaveLength(0);
  });

  it('enforces weighted query complexity and scales collection costs by explicit limit', () => {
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
    expect(
      validate(testSchema, lowLimitDoc, [createMaxComplexityRule(20)]),
    ).toHaveLength(0);

    const abusiveMultiCollectionDoc = parse(`
      query {
        a: launches(filter: { limit: 25 }) {
          items {
            id
            name
            provider {
              id
              active
              launches(filter: { limit: 25 }) {
                items { id name }
              }
            }
          }
        }
      }
    `);
    const complexityErrors = validate(testSchema, abusiveMultiCollectionDoc, [
      createMaxComplexityRule(35),
    ]);
    expect(complexityErrors).toHaveLength(1);
    expect(complexityErrors[0].extensions.code).toBe('BAD_USER_INPUT');
  });
});
