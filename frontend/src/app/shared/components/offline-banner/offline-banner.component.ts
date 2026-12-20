import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NetworkStatusService } from '../../../core/services/network-status.service';

/** A thin bar shown only while the browser is offline. Mount once, at the top of the shell. */
@Component({
  selector: 'app-offline-banner',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (!network.online()) { <div class="bar" role="status">You are offline. Saving and loading will not work until you reconnect.</div> }`,
  styles: `.bar { padding: 8px 16px; background: #22241f; color: #fff; font-size: 13px; line-height: 1.5; text-align: center; }`,
})
export class OfflineBannerComponent {
  protected readonly network = inject(NetworkStatusService);
}
