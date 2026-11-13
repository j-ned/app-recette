import { Component, ElementRef, inject, viewChild } from '@angular/core';
import { AdminPagination } from '../../admin/ui/admin-pagination';
import type { HiddenContentRow } from '../domain/hidden-content-row';
import { ModerationGateway } from '../domain/moderation.gateway';
import { HiddenContentFacade } from '../hidden-content.facade';
import { HttpModerationGateway } from '../infra/http-moderation.gateway';
import { HiddenContentTable } from './hidden-content-table';

@Component({
  selector: 'app-hidden-content-section',
  imports: [HiddenContentTable, AdminPagination],
  providers: [HiddenContentFacade, { provide: ModerationGateway, useClass: HttpModerationGateway }],
  host: {
    role: 'region',
    'aria-labelledby': 'hidden-content-title',
    class: 'block space-y-6',
  },
  template: `
    <h2
      #heading
      id="hidden-content-title"
      tabindex="-1"
      class="scroll-mt-28 text-xl font-bold text-white focus:outline-none"
    >
      Contenus masqués
    </h2>
    <p role="status" class="text-sm text-zinc-300">{{ hidden.summary() }}</p>
    @if (hidden.readFailed()) {
      <p
        role="alert"
        class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
      >
        La liste des contenus masqués n’a pas pu être chargée.
      </p>
      <button
        type="button"
        (click)="hidden.retry()"
        class="cursor-pointer rounded-md bg-zinc-800 px-4 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        Réessayer
      </button>
    } @else if (hidden.listed()) {
      <app-hidden-content-table
        [rows]="hidden.rows()"
        [page]="hidden.page()"
        [pageCount]="hidden.pageCount()"
        [busy]="hidden.loading()"
        [busyId]="hidden.busyId()"
        (openRequested)="open($event)"
        (restoreRequested)="restore($event)"
      />
      <app-admin-pagination
        label="Pages des contenus masqués"
        [page]="hidden.page()"
        [pageCount]="hidden.pageCount()"
        (pageRequested)="goTo($event)"
      />
    }
  `,
})
export class HiddenContentSection {
  protected readonly hidden = inject(HiddenContentFacade);
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  protected goTo(page: number): void {
    if (this.hidden.goTo(page)) this.focusHeading();
  }

  protected async restore(row: HiddenContentRow): Promise<void> {
    if (await this.hidden.restore(row)) this.focusHeading();
  }

  protected open(row: HiddenContentRow): void {
    void this.hidden.open(row);
  }

  private focusHeading(): void {
    this.heading().nativeElement.focus();
  }
}
