import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, OnInit, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ConfirmsLeaving } from '../../../../core/guards/exam-leave.guard';
import { AuthService } from '../../../../core/services/auth.service';
import { AsyncAction } from '../../../../core/utils/async-resource';
import { ErrorStateComponent, LoadingStateComponent } from '../../../../shared/components/feedback/feedback-states.component';
import { MathTextComponent } from '../../../../shared/components/math-text/math-text.component';
import { MockAttemptDetail, MockQuestion } from '../../models/mock-test.model';
import { MockTestsService } from '../../services/mock-tests.service';
import { secondsLeft } from '../mock-attempt/mock-attempt.logic';
import { ExamStatus, STATUS_LABEL, examClock, examStatus, nextPosition, statusCounts, timeWarning } from './exam-room.logic';

/**
 * Full-screen exam room laid out like the AP/TS EAPCET computer-based test: section tabs, countdown, question palette with five states,
 * Save & Next / Mark for Review & Next / Clear Response, and a summary before submitting. The server owns the clock, the questions, the saved
 * answers and the score, so closing the browser and coming back resumes exactly where the student was.
 * As in the real test, an option you tick is only kept once you press Save & Next (or Mark for Review & Next).
 */
@Component({
  selector: 'app-exam-room-page',
  standalone: true,
  imports: [MathTextComponent, LoadingStateComponent, ErrorStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './exam-room.html',
  styleUrl: './exam-room.scss',
})
export class ExamRoomPage implements OnInit, ConfirmsLeaving {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly mocks = inject(MockTestsService);
  private readonly doc = inject(DOCUMENT);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly destroyRef = inject(DestroyRef);
  protected readonly candidate = inject(AuthService).user;

  protected readonly detail = signal<MockAttemptDetail | null>(null);
  protected readonly loadError = signal('');
  protected readonly actionError = signal('');
  protected readonly position = signal(1);
  protected readonly draft = signal<number | null>(null);
  protected readonly paletteOpen = signal(false);
  protected readonly summaryOpen = signal(false);
  protected readonly instructionsOpen = signal(false);
  protected readonly zoom = signal(1);
  protected readonly notice = signal('');
  protected readonly windowEvents = signal(0);
  protected readonly needsFullscreen = signal(false);
  protected readonly fullscreenSupported = signal(false);
  protected readonly statusLabel = STATUS_LABEL;
  private readonly now = signal(Date.now());
  private readonly offsetMs = signal(0);
  private attemptId = '';
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastEventAt = 0;
  private lastLeft = Number.MAX_SAFE_INTEGER;
  private finished = false;
  private expiring = false;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly status = computed(() => (this.loadError() ? 'error' : this.detail() ? 'ready' : 'loading'));
  protected readonly attempt = computed(() => this.detail()!.attempt);
  protected readonly questions = computed(() => this.detail()?.questions ?? []);
  protected readonly current = computed(() => this.questions().find((q) => q.position === this.position()) ?? this.questions()[0]);
  protected readonly sectionIndex = computed(() => {
    const sections = this.detail()?.attempt.sections ?? []; const p = this.position();
    return Math.max(0, sections.findIndex((s) => p >= s.from && p <= s.to));
  });
  protected readonly section = computed(() => this.detail()!.attempt.sections[this.sectionIndex()]);
  protected readonly sectionQuestions = computed(() => { const s = this.section(); return this.questions().filter((q) => q.position >= s.from && q.position <= s.to); });
  protected readonly sectionCounts = computed(() => statusCounts(this.sectionQuestions()));
  protected readonly allCounts = computed(() => statusCounts(this.questions()));
  protected readonly summaryRows = computed(() => (this.detail()?.attempt.sections ?? []).map((s) => ({ name: s.name, ...statusCounts(this.questions().filter((q) => q.position >= s.from && q.position <= s.to)) })));
  protected readonly left = computed(() => { const d = this.detail(); return d ? secondsLeft(d.attempt.deadlineAt, this.offsetMs(), this.now()) : 0; });
  protected readonly clock = computed(() => examClock(this.left()));
  protected readonly unsaved = computed(() => { const q = this.current(); return !!q && this.draft() !== q.selectedPosition; });
  protected readonly marks = computed(() => { const d = this.detail(); return d ? '+1' : ''; });

  protected readonly submitAction = new AsyncAction(async () => {
    const result = await this.mocks.submit(this.attemptId);
    this.finished = true; this.stopTimer(); await this.leaveFullscreen();
    await this.router.navigate(['/mock-tests/attempts', result.attempt.id]);
  }, (e) => this.mocks.errorMessage(e));

  ngOnInit(): void {
    this.attemptId = this.route.snapshot.paramMap.get('attemptId') ?? '';
    this.destroyRef.onDestroy(() => { this.stopTimer(); if (this.noticeTimer) clearTimeout(this.noticeTimer); });
    this.fullscreenSupported.set(this.isBrowser && !!this.doc.fullscreenEnabled);
    void this.load();
  }

  protected async load(): Promise<void> {
    this.loadError.set('');
    try {
      const data = await this.mocks.attempt(this.attemptId);
      if (data.attempt.status === 'submitted') { this.finished = true; await this.router.navigate(['/mock-tests/attempts', this.attemptId], { replaceUrl: true }); return; }
      this.offsetMs.set(new Date(data.attempt.serverNow).getTime() - Date.now()); this.now.set(Date.now());
      this.windowEvents.set(data.attempt.windowEvents ?? 0);
      this.detail.set(data);
      if (!this.timer) this.startTimer();
      this.updateFullscreenState();
      void this.mocks.loadDetail(data.attempt.testCode);
      // resume where the student left off: the first question they have not answered, otherwise the first question
      const first = data.questions.find((q) => q.selectedPosition === null && !q.markedForReview) ?? data.questions[0];
      this.open(first.position);
    } catch (e) { this.loadError.set(this.mocks.errorMessage(e)); }
  }

  // ---- clock -------------------------------------------------------------------------------------------------------
  private startTimer(): void {
    if (!this.isBrowser) return;
    this.timer = setInterval(() => {
      this.now.set(Date.now());
      const left = this.left();
      const warn = timeWarning(this.lastLeft, left); this.lastLeft = left;
      if (warn) this.flash(`${warn} minute${warn === 1 ? '' : 's'} left.`);
      if (left <= 0) void this.expire();
    }, 1000);
  }
  private stopTimer(): void { if (this.timer) { clearInterval(this.timer); this.timer = null; } }

  /** Time is up: the server closes the attempt itself; we only fetch the outcome and move to the result. */
  private async expire(): Promise<void> {
    if (this.expiring || this.finished) return;
    this.expiring = true;
    try {
      const data = await this.mocks.attempt(this.attemptId);
      if (data.attempt.status === 'submitted') { this.finished = true; this.stopTimer(); await this.leaveFullscreen(); await this.router.navigate(['/mock-tests/attempts', this.attemptId], { replaceUrl: true }); }
    } catch (e) { this.actionError.set(this.mocks.errorMessage(e)); }
    finally { setTimeout(() => { this.expiring = false; }, 2000); }
  }

  protected flash(message: string): void {
    this.notice.set(message);
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.notice.set(''), 8000);
  }

  // ---- navigation and saving ---------------------------------------------------------------------------------------
  /** Shows a question. Visiting it is recorded, but an unsaved tick on the question we leave is dropped, as in the real test. */
  protected open(position: number): void {
    const q = this.questions().find((x) => x.position === position); if (!q) return;
    this.position.set(position); this.draft.set(q.selectedPosition); this.actionError.set(''); this.paletteOpen.set(false);
    if (!q.visited) { this.patch(position, { visited: true }); void this.mocks.saveAnswer(this.attemptId, { position, visited: true }).catch(() => undefined); }
  }
  protected goSection(index: number): void { const s = this.attempt().sections[index]; if (s) this.open(s.from); }
  protected back(): void { this.open(Math.max(1, this.position() - 1)); }
  protected next(): void { this.open(nextPosition(this.position(), this.attempt().totalQuestions)); }
  protected pick(option: number): void { this.draft.set(option); }

  protected async saveNext(): Promise<void> {
    const q = this.current();
    if (this.draft() !== null) await this.save(q.position, { selectedPosition: this.draft(), markedForReview: false });
    this.next();
  }
  protected async markNext(): Promise<void> {
    const q = this.current();
    await this.save(q.position, this.draft() !== null ? { selectedPosition: this.draft(), markedForReview: true } : { markedForReview: true });
    this.next();
  }
  protected async clearResponse(): Promise<void> {
    const q = this.current(); this.draft.set(null);
    if (q.selectedPosition !== null) await this.save(q.position, { selectedPosition: null });
  }

  /** Shows the change at once, then confirms it with the server; if the server refuses, the screen returns to what the server holds. */
  private async save(position: number, change: { selectedPosition?: number | null; markedForReview?: boolean }): Promise<void> {
    const before = this.questions().find((x) => x.position === position)!;
    const snapshot = { selectedPosition: before.selectedPosition, markedForReview: before.markedForReview, visited: before.visited };
    this.actionError.set('');
    this.patch(position, { ...change, visited: true });
    try {
      const saved = await this.mocks.saveAnswer(this.attemptId, { position, ...change });
      this.patch(position, { selectedPosition: saved.selectedPosition, markedForReview: saved.markedForReview, visited: saved.visited });
    } catch (e) {
      this.actionError.set(this.mocks.errorMessage(e));
      const code = (e as { error?: { error?: { code?: string } } })?.error?.error?.code;
      if (code === 'TIME_UP' || code === 'ATTEMPT_ALREADY_SUBMITTED') await this.expire(); else { this.patch(position, snapshot); this.draft.set(snapshot.selectedPosition); }
    }
  }
  private patch(position: number, change: Partial<Pick<MockQuestion, 'selectedPosition' | 'markedForReview' | 'visited'>>): void {
    this.detail.update((d) => d && { ...d, questions: d.questions.map((q) => (q.position === position ? { ...q, ...change } : q)) });
  }

  protected status_(q: MockQuestion): ExamStatus { return examStatus(q); }
  protected statusText(q: MockQuestion): string { return STATUS_LABEL[examStatus(q)]; }
  protected letter(p: number): string { return String.fromCharCode(64 + p); }
  protected zoomBy(delta: number): void { this.zoom.set(Math.min(1.5, Math.max(0.85, Math.round((this.zoom() + delta) * 100) / 100))); }
  protected readonly instructions = computed(() => this.mocks.detail.data()?.instructions ?? []);

  // ---- full screen and leaving the window --------------------------------------------------------------------------
  protected async enterFullscreen(): Promise<void> {
    try { await this.doc.documentElement.requestFullscreen(); } catch { /* the browser refused; the banner stays so the student can try again */ }
    this.updateFullscreenState();
  }
  private async leaveFullscreen(): Promise<void> { try { if (this.doc.fullscreenElement) await this.doc.exitFullscreen(); } catch { /* ignore */ } }
  private updateFullscreenState(): void { this.needsFullscreen.set(this.isBrowser && this.fullscreenSupported() && !this.finished && !this.doc.fullscreenElement); }

  @HostListener('document:fullscreenchange')
  protected onFullscreenChange(): void {
    const wasNeeded = this.needsFullscreen(); this.updateFullscreenState();
    if (!wasNeeded && this.needsFullscreen()) this.report('fullscreen_exit', 'You left full screen. This has been recorded.');
  }
  @HostListener('document:visibilitychange')
  protected onVisibility(): void { if (this.doc.visibilityState === 'hidden') this.report('tab_hidden', 'You switched away from the exam. This has been recorded.'); }
  @HostListener('window:blur')
  protected onBlur(): void {
    setTimeout(() => { if (this.doc.visibilityState === 'visible' && !this.doc.hasFocus()) this.report('window_blur', 'You clicked outside the exam window. This has been recorded.'); }, 400);
  }
  @HostListener('window:beforeunload', ['$event'])
  protected onUnload(event: BeforeUnloadEvent): void { if (!this.finished && this.detail()) { event.preventDefault(); event.returnValue = ''; } }
  @HostListener('contextmenu', ['$event']) protected noMenu(event: Event): void { event.preventDefault(); }
  @HostListener('copy', ['$event']) protected noCopy(event: Event): void { event.preventDefault(); }

  private report(kind: 'tab_hidden' | 'window_blur' | 'fullscreen_exit', message: string): void {
    if (this.finished || !this.detail()) return;
    const t = Date.now(); if (t - this.lastEventAt < 2000) return; this.lastEventAt = t;
    this.flash(message);
    this.mocks.reportWindowEvent(this.attemptId, kind).then((r) => this.windowEvents.set(r.windowEvents)).catch(() => undefined);
  }

  canLeave(): boolean {
    if (this.finished || !this.detail()) return true;
    return this.isBrowser ? window.confirm('Leave the exam? Your time keeps running. You can resume from Mock tests until the clock ends.') : true;
  }
}
