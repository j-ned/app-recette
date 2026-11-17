import { Component, input } from '@angular/core';

@Component({
  selector: 'app-read-only-notice',
  host: {
    class: 'block rounded-md border border-white/10 bg-zinc-900/60 p-4 text-sm text-zinc-300',
  },
  template: `Vous ne partagez plus de groupe avec {{ correspondentName() }} : vous pouvez relire
    cette conversation, mais plus y écrire.`,
})
export class ReadOnlyNotice {
  readonly correspondentName = input.required<string>();
}
