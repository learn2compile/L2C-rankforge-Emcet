import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EmptyStateComponent, ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { NoticeComponent } from '../../../../shared/components/notice/notice.component';
import { PageHeaderComponent } from '../../../../shared/components/page-header/page-header.component';
import { StatusPillComponent } from '../../../../shared/components/status-pill/status-pill.component';
import { MockTestsService } from '../../services/mock-tests.service';

/** Screen: the mock tests the server currently offers. Nothing here is invented: no test means an empty state. */
@Component({
  selector: 'app-mock-tests-home-page',
  standalone: true,
  imports: [RouterLink, NoticeComponent, PageHeaderComponent, StatusPillComponent, LoadingStateComponent, ErrorStateComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './mock-tests-home.html',
  styleUrl: './mock-tests-home.scss',
})
export class MockTestsHomePage implements OnInit {
  protected readonly mocks = inject(MockTestsService);
  ngOnInit(): void { void this.mocks.loadTests(); }
  protected marking(t: { marksCorrect: number; marksIncorrect: number }): string {
    return t.marksIncorrect > 0 ? `+${t.marksCorrect} correct, −${t.marksIncorrect} wrong` : `+${t.marksCorrect} per correct answer, no negative marking`;
  }
}
