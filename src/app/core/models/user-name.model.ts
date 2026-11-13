import * as z from 'zod';

export const UserNameSchema = z
  .string()
  // Avant le trim : Better Auth enregistre la valeur brute, un saut de ligne en bord passerait sinon.
  .refine((name) => !/\p{Cc}/u.test(name), 'Le nom ne peut pas contenir de saut de ligne.')
  .trim()
  .min(1, 'Saisissez votre nom.')
  .max(60, 'Le nom ne doit pas dépasser 60 caractères.')
  .refine((name) => !/https?:\/\/|www\./i.test(name), 'Le nom ne peut pas contenir d’adresse web.');
