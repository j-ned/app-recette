import {
  FieldTree,
  SchemaPath,
  email,
  minLength,
  required,
  validate,
} from '@angular/forms/signals';

const MIN_PASSWORD_LENGTH = 12;

export function emailAddress(path: SchemaPath<string>): void {
  const message = 'Saisissez une adresse email valide.';
  required(path, { message });
  email(path, { message });
}

export function strongPassword(password: SchemaPath<string>): void {
  const message = `Le mot de passe doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères.`;
  required(password, { message });
  minLength(password, MIN_PASSWORD_LENGTH, { message });
}

export function newPassword(password: SchemaPath<string>, confirmation: SchemaPath<string>): void {
  strongPassword(password);
  validate(confirmation, ({ value, valueOf }) =>
    value() === valueOf(password)
      ? undefined
      : { kind: 'mismatch', message: 'Les deux mots de passe ne correspondent pas.' },
  );
}

export function focusFirstInvalidField(form: FieldTree<unknown>): void {
  form().errorSummary()[0]?.fieldTree().focusBoundControl();
}
