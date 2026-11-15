import { Injectable, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { GroupsGateway } from '../groups/domain/groups.gateway';
import { toGroupOptions } from './domain/group-options';

@Injectable()
export class MyGroupOptions {
  private readonly gateway = inject(GroupsGateway);
  private readonly groups = rxResource({ stream: () => this.gateway.list() });

  readonly options = computed(() =>
    this.groups.hasValue() ? toGroupOptions(this.groups.value()) : [],
  );
  private readonly status = computed<'loading' | 'failed' | 'ready'>(() => {
    if (this.groups.error() !== undefined) return 'failed';
    return this.groups.hasValue() ? 'ready' : 'loading';
  });
  /** Aide à afficher sous le choix du groupe : lecture en échec, ou aucun groupe à proposer. */
  readonly hint = computed<'failed' | 'no-group' | null>(() => {
    const status = this.status();
    if (status === 'failed') return 'failed';
    return status === 'ready' && this.options().length === 0 ? 'no-group' : null;
  });
}
