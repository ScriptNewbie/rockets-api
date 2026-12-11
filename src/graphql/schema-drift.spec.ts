import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  GRAPHQL_SDL_FILE_HEADER,
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from '@nestjs/graphql';
import { Test } from '@nestjs/testing';
import { lexicographicSortSchema, printSchema } from 'graphql';
import { GRAPHQL_RESOLVERS } from './graphql.module.js';

describe('GraphQL schema drift guard', () => {
  it('matches committed src/schema.gql without drift', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [GraphQLSchemaBuilderModule],
    }).compile();

    try {
      const schemaFactory = moduleRef.get(GraphQLSchemaFactory);
      const schema = await schemaFactory.create([...GRAPHQL_RESOLVERS]);
      const generatedSdl =
        GRAPHQL_SDL_FILE_HEADER + printSchema(lexicographicSortSchema(schema));
      const committedSdl = readFileSync(
        join(import.meta.dirname, '..', 'schema.gql'),
        'utf8',
      );

      expect(generatedSdl).toBe(committedSdl);
    } finally {
      await moduleRef.close();
    }
  });
});
