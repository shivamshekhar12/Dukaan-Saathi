import { z } from 'zod';

export const CreateCustomerSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required').max(120),
  phone: z.string().trim().max(25).optional().nullable(),
});

export const UpdateCustomerSchema = z
  .object({
    name: z.string().trim().min(1, 'Customer name cannot be empty').max(120).optional(),
    phone: z.string().trim().max(25).optional().nullable(),
  })
  .refine((v) => v.name !== undefined || v.phone !== undefined, {
    message: 'At least one field (name or phone) must be provided',
  });

export const ListCustomersQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  includeArchived: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).max(10000).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
