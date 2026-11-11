import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { Icon } from '../../../shared/ui/icon/icon';
import { CatalogFacade } from '../catalog.facade';
import { CatalogFiltersPanel } from './catalog-filters-panel';

@Component({
  selector: 'app-catalog-filters',
  imports: [Icon, CatalogFiltersPanel],
  host: {
    class: 'relative flex items-center',
    '(keydown.escape)': 'closeAndRefocus()',
  },
  template: `
    <button
      #toggleButton
      type="button"
      class="flex items-center gap-1.5 p-1 rounded text-sm font-medium text-zinc-300 hover:text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      [attr.aria-expanded]="open()"
      [attr.aria-controls]="open() ? panelId : null"
      (click)="open.set(!open())"
    >
      <app-icon name="sliders" class="w-5 h-5" />
      <span class="sr-only sm:not-sr-only sm:whitespace-nowrap">Filtres</span
      ><span class="sr-only">{{ countSuffix() }}</span>
      @if (activeCount() > 0) {
        <span
          aria-hidden="true"
          class="min-w-5 rounded-full bg-red-600 px-1.5 text-center text-xs font-bold text-white"
          >{{ activeCount() }}</span
        >
      }
    </button>
    @if (open()) {
      <app-catalog-filters-panel [id]="panelId" />
    }
  `,
})
export class CatalogFilters {
  private readonly facade = inject(CatalogFacade);
  private readonly toggleButton = viewChild.required<ElementRef<HTMLButtonElement>>('toggleButton');

  protected readonly panelId = 'catalog-filters-panel';
  protected readonly open = signal(false);
  protected readonly activeCount = this.facade.activeCriteriaCount;
  protected readonly countSuffix = computed(() => {
    const count = this.activeCount();
    if (count === 0) return '';
    return count === 1 ? ', 1 actif' : `, ${String(count)} actifs`;
  });

  protected closeAndRefocus(): void {
    if (!this.open()) return;
    this.open.set(false);
    this.toggleButton().nativeElement.focus();
  }
}
