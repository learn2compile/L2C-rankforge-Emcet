import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EmptyStateComponent, ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { PageHeaderComponent } from '../../../../shared/components/page-header/page-header.component';
import { ProgressBarComponent } from '../../../../shared/components/progress/progress-bar.component';
import { SubjectBadgeComponent } from '../../../../shared/components/subject-badge/subject-badge.component';
import { subjectTheme } from '../../../../shared/utils/subject-theme';
import { LearnTabsComponent } from '../../components/learn-tabs/learn-tabs.component';
import { SyllabusService } from '../../services/syllabus.service';

/** Screen: Subjects & Syllabus. Lists the three subjects with the student's real topic progress. */
@Component({
  selector: 'app-subjects-page',
  standalone: true,
  imports: [RouterLink, IconComponent, PageHeaderComponent, SubjectBadgeComponent, ProgressBarComponent, LearnTabsComponent, LoadingStateComponent, ErrorStateComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './subjects.html',
  styleUrl: './subjects.scss',
})
export class SubjectsPage implements OnInit {
  protected readonly syllabus = inject(SyllabusService);

  ngOnInit(): void { void this.syllabus.loadOverview(); }
  protected reload(): void { void this.syllabus.loadOverview(); }

  /** Colour class and badge letter for a subject code. */
  protected theme(code: string) { return subjectTheme(code); }
}
