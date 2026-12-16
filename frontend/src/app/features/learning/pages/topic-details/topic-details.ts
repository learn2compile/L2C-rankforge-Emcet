import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { subjectTheme } from '../../models/subject-theme';
import { TopicDetail, TopicStatus } from '../../models/syllabus.model';
import { SyllabusService } from '../../services/syllabus.service';

const LABELS: Record<TopicStatus, string> = { not_started: 'Not started', in_progress: 'In progress', completed: 'Completed' };

/**
 * Screen: Topic details. Shows where a topic sits in the syllabus, the student's own status, and previous/next topics.
 * Lesson notes and topic practice do not exist yet, and the page says so instead of showing placeholder content.
 */
@Component({
  selector: 'app-topic-details-page',
  standalone: true,
  imports: [RouterLink, IconComponent, LoadingStateComponent, ErrorStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './topic-details.html',
  styleUrl: './topic-details.scss',
})
export class TopicDetailsPage {
  private readonly route = inject(ActivatedRoute);
  private readonly syllabus = inject(SyllabusService);

  protected readonly topic = signal<TopicDetail | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly saving = signal(false);
  protected readonly actionError = signal('');
  protected readonly theme = computed(() => subjectTheme(this.topic()?.subject.code ?? ''));
  protected readonly statusLabel = computed(() => LABELS[this.topic()?.status ?? 'not_started']);
  private id = '';

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe((params) => {
      this.id = params.get('id') ?? '';
      void this.load();
    });
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    this.actionError.set('');
    this.topic.set(null);
    try { this.topic.set(await this.syllabus.getTopic(this.id)); }
    catch (error) { this.error.set(this.syllabus.errorMessage(error)); }
    finally { this.loading.set(false); }
  }

  protected async setStatus(status: TopicStatus): Promise<void> {
    const current = this.topic();
    if (!current || this.saving()) return;
    this.saving.set(true);
    this.actionError.set('');
    try { this.topic.set(await this.syllabus.setTopicStatusFor(current.id, status)); }
    catch (error) { this.actionError.set(this.syllabus.errorMessage(error)); }
    finally { this.saving.set(false); }
  }
}
