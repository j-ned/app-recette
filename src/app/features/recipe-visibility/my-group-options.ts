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
  readonly status = computed<'loading' | 'failed' | 'ready'>(() => {
    if (this.groups.error() !== undefined) return 'failed';
    return this.groups.hasValue() ? 'ready' : 'loading';
  });
}
