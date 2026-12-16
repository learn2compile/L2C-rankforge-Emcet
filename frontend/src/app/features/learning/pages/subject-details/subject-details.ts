import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { EmptyStateComponent, ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { ProgressBarComponent } from '../../../../shared/components/progress/progress-bar.component';
import { subjectTheme } from '../../models/subject-theme';
import { SubjectDetail, Topic, TopicStatus } from '../../models/syllabus.model';
import { SyllabusService } from '../../services/syllabus.service';

const NEXT_STATUS: Record<TopicStatus, TopicStatus> = { not_started: 'in_progress', in_progress: 'completed', completed: 'not_started' };

/** Screen: one subject's chapters and topics, with per-topic learning status. */
@Component({
  selector: 'app-subject-details-page',
  standalone: true,
  imports: [RouterLink, IconComponent, ProgressBarComponent, LoadingStateComponent, ErrorStateComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './subject-details.html',
  styleUrl: './subject-details.scss',
})
export class SubjectDetailsPage {
  private readonly route = inject(ActivatedRoute);
  private readonly syllabus = inject(SyllabusService);

  protected readonly subject = signal<SubjectDetail | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly busyTopicId = signal<number | null>(null);
  protected readonly actionError = signal('');
  private code = '';

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe((params) => {
      this.code = params.get('code') ?? '';
      void this.load();
    });
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    this.subject.set(null);
    try { this.subject.set(await this.syllabus.getSubject(this.code)); }
    catch (error) { this.error.set(this.syllabus.errorMessage(error)); }
    finally { this.loading.set(false); }
  }

  /** not_started → in_progress → completed → (undo) not_started. The server returns the refreshed subject. */
  protected async advance(topic: Topic): Promise<void> {
    if (this.busyTopicId() !== null) return;
    this.busyTopicId.set(topic.id);
    this.actionError.set('');
    try { this.subject.set(await this.syllabus.setTopicStatus(topic.id, NEXT_STATUS[topic.status])); }
    catch (error) { this.actionError.set(this.syllabus.errorMessage(error)); }
    finally { this.busyTopicId.set(null); }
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

  /** Colour class and badge letter for a subject code. */
  protected theme(code: string) { return subjectTheme(code); }
}
