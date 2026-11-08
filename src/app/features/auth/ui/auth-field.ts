import { Component, computed, input } from '@angular/core';
import { FieldTree, FormField } from '@angular/forms/signals';

@Component({
  selector: 'app-auth-field',
  imports: [FormField],
  host: { class: 'block space-y-1.5' },
  template: `
    <label [for]="inputId()" class="block text-sm font-medium text-zinc-200">{{ label() }}</label>
    <input
      [id]="inputId()"
      [type]="type()"
      [autocomplete]="autocomplete()"
      [attr.inputmode]="inputMode()"
      [formField]="field()"
      [attr.aria-invalid]="error() !== null"
      [attr.aria-describedby]="error() === null ? null : errorId()"
      class="w-full rounded-md border border-zinc-500 bg-zinc-900 px-3 py-2 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
    />
    @if (error(); as message) {
      <p [id]="errorId()" class="text-sm text-red-300">{{ message }}</p>
    }
  `,
})
export class AuthField {
  readonly field = input.required<FieldTree<string>>();
  readonly inputId = input.required<string>();
  readonly label = input.required<string>();
  readonly type = input.required<'text' | 'email' | 'password'>();
  readonly autocomplete = input.required<string>();
  readonly inputMode = input<'numeric' | null>(null);

  protected readonly errorId = computed(() => `${this.inputId()}-error`);
  protected readonly error = computed(() => {
    const state = this.field()();
    return state.touched() ? (state.errors()[0]?.message ?? null) : null;
  });
}
