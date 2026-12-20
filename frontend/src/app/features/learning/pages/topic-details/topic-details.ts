import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AsyncAction, AsyncResource } from '../../../../core/utils/async-resource';
import { ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { NoticeComponent } from '../../../../shared/components/notice/notice.component';
import { StatusPillComponent } from '../../../../shared/components/status-pill/status-pill.component';
import { SubjectBadgeComponent } from '../../../../shared/components/subject-badge/subject-badge.component';
import { subjectTheme } from '../../../../shared/utils/subject-theme';
import { TopicStatus } from '../../models/syllabus.model';
import { SyllabusService } from '../../services/syllabus.service';

const LABELS: Record<TopicStatus, string> = { not_started: 'Not started', in_progress: 'In progress', completed: 'Completed' };

/**
 * Screen: Topic details. Shows where a topic sits in the syllabus, the student's own status, and previous/next topics.
 * Lesson notes and topic practice do not exist yet, and the page says so instead of showing placeholder content.
 */
@Component({
  selector: 'app-topic-details-page',
  standalone: true,
  imports: [RouterLink, IconComponent, NoticeComponent, StatusPillComponent, SubjectBadgeComponent, LoadingStateComponent, ErrorStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './topic-details.html',
  styleUrl: './topic-details.scss',
})
export class TopicDetailsPage {
  private readonly route = inject(ActivatedRoute);
  private readonly syllabus = inject(SyllabusService);

  protected readonly topic = new AsyncResource((id: string) => this.syllabus.getTopic(id));
  protected readonly save = new AsyncAction((id: number, status: TopicStatus) => this.syllabus.setTopicStatusFor(id, status));
  protected readonly themeClass = computed(() => subjectTheme(this.topic.data()?.subject.code ?? '').cssClass);
  protected readonly statusLabel = computed(() => LABELS[this.topic.data()?.status ?? 'not_started']);
  private id = '';

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe((params) => {
      this.id = params.get('id') ?? '';
      this.save.clearError();
      void this.topic.load(this.id);
    });
  }

  protected reload(): void { void this.topic.reload(); }

  protected async setStatus(status: TopicStatus): Promise<void> {
    const current = this.topic.data();
    if (!current) return;
    const updated = await this.save.run(current.id, status);
    // Ignore the answer if the student has already moved to another topic while it was saving.
    if (updated && this.topic.data()?.id === updated.id) this.topic.data.set(updated);
  }
}
