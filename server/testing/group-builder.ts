import { type CreateGroupInput, CreateGroupSchema } from '../../src/app/core/models/group.model.js';

export const aCreateGroupInput = (overrides: Partial<CreateGroupInput> = {}): CreateGroupInput =>
  CreateGroupSchema.parse({
    name: 'Famille Martin',
    description: 'Les recettes du dimanche',
    ...overrides,
  });
