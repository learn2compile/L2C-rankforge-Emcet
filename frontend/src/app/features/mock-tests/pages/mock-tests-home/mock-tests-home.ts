import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { NoticeComponent } from '../../../../shared/components/notice/notice.component';
import { PageHeaderComponent } from '../../../../shared/components/page-header/page-header.component';
import { StatusPillComponent } from '../../../../shared/components/status-pill/status-pill.component';
import { ProgressBarComponent } from '../../../../shared/components/progress/progress-bar.component';
import { SyllabusService } from '../../../learning/services/syllabus.service';

interface PlannedFeature { title: string; description: string }

/**
 * Screen: Mock Tests home. No test content, scoring rules or attempt API exist yet, so this page does not offer an
 * attempt it cannot run. It shows the student's real syllabus coverage (the thing that decides readiness for a mock),
 * and describes what mock tests will provide as "planned" information, not as buttons.
 */
@Component({
  selector: 'app-mock-tests-home-page',
  standalone: true,
  imports: [RouterLink, IconComponent, NoticeComponent, PageHeaderComponent, StatusPillComponent, ProgressBarComponent, LoadingStateComponent, ErrorStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './mock-tests-home.html',
  styleUrl: './mock-tests-home.scss',
})
export class MockTestsHomePage implements OnInit {
  protected readonly syllabus = inject(SyllabusService);

  protected readonly planned: readonly PlannedFeature[] = [
    { title: 'Timed practice tests', description: 'A timer, a question palette, mark for review and a confirmation step before you submit.' },
    { title: 'Scoring done by the server', description: 'Your result is calculated by RankForge, using the scoring rules that were in force when you started.' },
    { title: 'Review after every test', description: 'Go through each question with your answer, the correct answer and the explanation.' },
    { title: 'Subject-wise tests', description: 'Shorter tests on one subject when you do not have time for a full paper.' },
  ];

  ngOnInit(): void { void this.syllabus.loadOverview(); }
  protected reload(): void { void this.syllabus.loadOverview(); }
}
