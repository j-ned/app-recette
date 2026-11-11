import { Component, ElementRef, computed, inject, input } from '@angular/core';
import type { CommentRow } from '../domain/comment-row';

@Component({
  selector: 'app-comment-item',
  host: {
    role: 'article',
    tabindex: '-1',
    '[attr.aria-labelledby]': 'headingId()',
    class:
      'block space-y-2 rounded-lg bg-zinc-800 p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
  },
  template: `
    <p [id]="headingId()" class="flex flex-wrap items-center gap-2 text-sm">
      <span class="font-semibold text-white">{{ comment().authorName }}</span>
      <span
        class="rounded-full px-2 py-0.5 text-xs font-semibold"
        [class]="
          comment().kind === 'suggestion'
            ? 'bg-amber-950 text-amber-300'
            : 'bg-sky-950 text-sky-300'
        "
        >{{ comment().kindLabel }}</span
      >
      <time
        [attr.datetime]="comment().createdAt"
        [title]="comment().publishedAt"
        class="text-zinc-400"
        >{{ comment().publishedAgo }}</time
      >
    </p>
    <p class="whitespace-pre-line break-words text-zinc-300">{{ comment().body }}</p>
  `,
})
export class CommentItem {
  readonly comment = input.required<CommentRow>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly headingId = computed(() => `comment-${this.comment().id}-heading`);

  focus(): void {
    this.host.nativeElement.focus();
  }
}
