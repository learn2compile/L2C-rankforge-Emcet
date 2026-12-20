import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AsyncAction, AsyncResource } from '../../../../core/utils/async-resource';
import { EmptyStateComponent, ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { NoticeComponent } from '../../../../shared/components/notice/notice.component';
import { ProgressBarComponent } from '../../../../shared/components/progress/progress-bar.component';
import { StatusPillComponent } from '../../../../shared/components/status-pill/status-pill.component';
import { SubjectBadgeComponent } from '../../../../shared/components/subject-badge/subject-badge.component';
import { subjectTheme } from '../../../../shared/utils/subject-theme';
import { SubjectDetail, Topic, TopicStatus } from '../../models/syllabus.model';
import { SyllabusService } from '../../services/syllabus.service';

const NEXT_STATUS: Record<TopicStatus, TopicStatus> = { not_started: 'in_progress', in_progress: 'completed', completed: 'not_started' };

/** Screen: one subject's chapters and topics, with per-topic learning status. */
@Component({
  selector: 'app-subject-details-page',
  standalone: true,
  imports: [RouterLink, IconComponent, NoticeComponent, StatusPillComponent, SubjectBadgeComponent, ProgressBarComponent, LoadingStateComponent, ErrorStateComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './subject-details.html',
  styleUrl: './subject-details.scss',
})
export class SubjectDetailsPage {
  private readonly route = inject(ActivatedRoute);
  private readonly syllabus = inject(SyllabusService);

  protected readonly subject = new AsyncResource((code: string) => this.syllabus.getSubject(code));
  protected readonly change = new AsyncAction((topicId: number, status: TopicStatus) => this.syllabus.setTopicStatus(topicId, status));
  protected readonly busyTopicId = signal<number | null>(null);

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe((params) => {
      this.change.clearError();
      this.busyTopicId.set(null);
      void this.subject.load(params.get('code') ?? '');
    });
  }

  protected reload(): void { void this.subject.reload(); }

  /** not_started → in_progress → completed → (undo) not_started. The server returns the refreshed subject. */
  protected async advance(topic: Topic): Promise<void> {
    if (this.busyTopicId() !== null) return;
    this.busyTopicId.set(topic.id);
    const updated = await this.change.run(topic.id, NEXT_STATUS[topic.status]);
    this.busyTopicId.set(null);
    // Ignore the answer if the student has already moved to another subject while it was saving.
    if (updated && this.subject.data()?.code === updated.code) this.subject.data.set(updated);
  }

  protected actionLabel(status: TopicStatus): string {
    return status === 'not_started' ? 'Start topic' : status === 'in_progress' ? 'Mark complete' : 'Undo';
  }
  protected statusLabel(status: TopicStatus): string {
    return status === 'not_started' ? 'Not started' : status === 'in_progress' ? 'In progress' : 'Completed';
  }
  /** The chapter holding the suggested next topic starts expanded. */
  protected isOpen(chapterIndex: number, subject: SubjectDetail): boolean {
    const next = subject.nextTopic;
    if (!next) return chapterIndex === 0;
    return subject.chapters[chapterIndex].topics.some((topic) => topic.id === next.id);
  }

  /** Colour class for a subject code. */
  protected themeClass(code: string): string { return subjectTheme(code).cssClass; }
}
