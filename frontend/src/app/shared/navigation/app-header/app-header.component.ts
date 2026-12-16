import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { ExamContextService } from '../../../core/services/exam-context.service';
import { IconComponent } from '../../components/icon/icon.component';

/** The single authenticated header. Mobile: menu button + brand. Tablet/desktop: page title (the sidebar carries the brand). */
@Component({
  selector: 'app-header',
  standalone: true,
  imports: [RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app-header.component.html',
  styleUrl: './app-header.component.scss',
})
export class AppHeaderComponent {
  private readonly auth = inject(AuthService);
  protected readonly exam = inject(ExamContextService);

  readonly pageTitle = input('');
  readonly menuOpen = input(false);
  readonly menuToggle = output<void>();

  protected readonly initial = computed(() => (this.auth.user()?.name?.trim().charAt(0) || 'S').toUpperCase());
}
