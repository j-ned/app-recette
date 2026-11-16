import { Component, computed, effect, inject, input, model, untracked } from '@angular/core';
import type { FormValueControl } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import type { VisibleTo } from '../../../core/models/recipe-visibility.model';
import { GroupsGateway } from '../../groups/domain/groups.gateway';
import { HttpGroupsGateway } from '../../groups/infra/http-groups.gateway';
import { MyGroupOptions } from '../my-group-options';

@Component({
  selector: 'app-visible-to-field',
  imports: [RouterLink],
  providers: [MyGroupOptions, { provide: GroupsGateway, useClass: HttpGroupsGateway }],
  host: { class: 'block' },
  template: `
    <label for="visible-to" class="block text-xs font-semibold text-zinc-400 mb-1">
      Visible par
    </label>
    <select
      #select
      id="visible-to"
      [attr.aria-describedby]="groups.hint() === null ? null : 'visible-to-hint'"
      (change)="choose(select.value)"
      class="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-white text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
    >
      <option value="" [selected]="chosenGroupId() === null">Tout le monde</option>
      @for (option of groups.options(); track option.id) {
        <option [value]="option.id" [selected]="option.id === chosenGroupId()">
          {{ option.name }}
        </option>
      }
    </select>
    @switch (groups.hint()) {
      @case ('failed') {
        <p id="visible-to-hint" class="mt-1 text-xs text-zinc-400">
          Vos groupes n’ont pas pu être chargés.
        </p>
      }
      @case ('no-group') {
        <p id="visible-to-hint" class="mt-1 text-xs text-zinc-400">
          <a routerLink="/groupes" class="text-white underline">Rejoignez ou créez un groupe</a>
          pour partager une recette en privé.
        </p>
      }
    }
  `,
})
export class VisibleToField implements FormValueControl<VisibleTo> {
  protected readonly groups = inject(MyGroupOptions);

  readonly value = model<VisibleTo>({ kind: 'public' });
  readonly proposedGroupId = input<string | null>(null);

  // Appliquée une seule fois, à la première lecture réussie : ne réécrase jamais un choix ultérieur.
  private readonly proposalEffect = effect(() => {
    const options = this.groups.options();
    if (options.length === 0) return;
    this.proposalEffect.destroy();
    const proposed = untracked(this.proposedGroupId);
    if (proposed !== null && options.some((option) => option.id === proposed)) {
      this.value.set({ kind: 'group', groupId: proposed });
    }
  });

  protected readonly chosenGroupId = computed(() => {
    const target = this.value();
    return target.kind === 'group' ? target.groupId : null;
  });

  protected choose(optionValue: string): void {
    this.value.set(
      optionValue === '' ? { kind: 'public' } : { kind: 'group', groupId: optionValue },
    );
  }
}
