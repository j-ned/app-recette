import { Component, output, signal } from '@angular/core';
import { FormField, FormRoot, form } from '@angular/forms/signals';

@Component({
  selector: 'app-account-search',
  imports: [FormField, FormRoot],
  host: { class: 'block' },
  template: `
    <form [formRoot]="searchForm" role="search" class="flex flex-wrap items-end gap-3">
      <div class="flex min-w-0 flex-1 flex-col gap-1.5 sm:max-w-md">
        <label for="account-search-term" class="text-sm font-semibold text-zinc-300">
          Rechercher par nom ou email
        </label>
        <input
          id="account-search-term"
          type="search"
          autocomplete="off"
          [formField]="searchForm.term"
          class="w-full rounded-md border border-zinc-600 bg-zinc-900 px-3 py-2 text-white placeholder:text-zinc-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        />
      </div>
      <button
        type="submit"
        class="cursor-pointer rounded-md bg-zinc-800 px-4 py-2 font-semibold text-zinc-200 hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        Rechercher
      </button>
    </form>
  `,
})
export class AccountSearch {
  readonly searched = output<string>();

  private readonly criteria = signal({ term: '' });
  protected readonly searchForm = form(this.criteria, {
    submission: { action: () => this.announce() },
  });

  private announce(): Promise<void> {
    this.searched.emit(this.criteria().term);
    return Promise.resolve();
  }
}
