// zod shapes shared by the REST API and the MCP tools.
import { z } from 'zod';

const text = (max = 500) => z.string().max(max).nullable().optional();

export const sexSchema = z.enum(['M', 'F', 'U']);
export const childRelationSchema = z.enum(['birth', 'adopted', 'step', 'foster', 'unknown']);
export const familyKindSchema = z.enum(['married', 'partners', 'unknown']);
export const taskStatusSchema = z.enum(['open', 'doing', 'done']);
export const roleSchema = z.enum(['owner', 'editor', 'viewer']);
export const idSchema = z.string().min(1).max(100);

export const personShape = {
  given_names: text(200),
  surname: text(200),
  birth_surname: text(200),
  nickname: text(200),
  sex: sexSchema.optional(),
  birth_date: text(100),
  birth_place: text(300),
  death_date: text(100),
  death_place: text(300),
  is_living: z.boolean().nullable().optional(),
  occupation: text(300),
  bio: text(100_000),
  external_ids: z.record(z.string(), z.string()).optional(),
  primary_media_id: idSchema.nullable().optional(),
};
export const personSchema = z.object(personShape).strict();

export const familyShape = {
  partner1_id: idSchema.nullable().optional(),
  partner2_id: idSchema.nullable().optional(),
  kind: familyKindSchema.optional(),
  marriage_date: text(100),
  marriage_place: text(300),
  divorce_date: text(100),
  notes: text(20_000),
  external_ids: z.record(z.string(), z.string()).optional(),
};
export const familyCreateSchema = z
  .object({ ...familyShape, children: z.array(z.object({ child_id: idSchema, relation: childRelationSchema.optional() })).max(100).optional() })
  .strict();
export const familyPatchSchema = z.object(familyShape).strict();

export const eventShape = {
  person_id: idSchema.nullable().optional(),
  family_id: idSchema.nullable().optional(),
  type: z.string().min(1).max(20).optional(),
  custom_type: text(200),
  date: text(100),
  place: text(300),
  description: text(5000),
  notes: text(20_000),
};
export const eventSchema = z.object(eventShape).strict();

export const sourceShape = {
  title: z.string().min(1).max(500),
  author: text(300),
  publication: text(500),
  repository: text(300),
  url: text(2000),
  notes: text(20_000),
};
export const sourceSchema = z.object(sourceShape).strict();

export const citationShape = {
  source_id: idSchema,
  person_id: idSchema.nullable().optional(),
  family_id: idSchema.nullable().optional(),
  event_id: idSchema.nullable().optional(),
  page: text(500),
  quality: z.number().int().min(0).max(3).nullable().optional(),
  text: text(20_000),
};
export const citationSchema = z.object(citationShape).strict();

export const taskShape = {
  title: z.string().min(1).max(500),
  person_id: idSchema.nullable().optional(),
  status: taskStatusSchema.optional(),
  notes: text(20_000),
};
export const taskSchema = z.object(taskShape).strict();
export const taskPatchSchema = taskSchema.partial().strict();

export const settingsPatchSchema = z
  .object({
    home_person_id: idSchema.nullable().optional(),
    tree_name: z.string().max(200).nullable().optional(),
  })
  .strict();

export const peopleSortSchema = z.enum(['name', 'birth', '-birth', 'updated']);

export const mediaTargetShape = {
  person_id: idSchema.optional(),
  family_id: idSchema.optional(),
  event_id: idSchema.optional(),
};
