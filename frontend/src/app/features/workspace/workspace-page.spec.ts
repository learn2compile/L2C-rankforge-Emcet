import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { of } from 'rxjs';
import { API_BASE_URL } from '../../core/config/api.config';
import { AuthService } from '../../core/services/auth.service';
import { clearCsrfCookie, flushMicrotasks, http, providersForApiSpec, signInTestUser } from '../../core/testing/api-test-utils';
import { WorkspaceKey, WorkspacePage } from './workspace-page';

describe('WorkspacePage', () => {
  afterEach(() => { http().verify(); clearCsrfCookie(); });

  function setup(screen: WorkspaceKey) {
    TestBed.configureTestingModule({ imports: [WorkspacePage], providers: [...providersForApiSpec(), { provide: ActivatedRoute, useValue: { data: of({ screen }), snapshot: { data: { screen } } } }] });
    signInTestUser();
    const fixture = TestBed.createComponent(WorkspacePage);
    fixture.detectChanges();
    return fixture;
  }
  const profile = (exam: 'AP' | 'TS') => ({ profile: { exam, targetYear: 2027 } });

  it('analytics shows no numbers and no buttons, only an honest notice and real links', () => {
    const fixture = setup('analytics');
    http().expectOne(`${API_BASE_URL}/profile`).flush(profile('AP'));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toBe('Progress & analytics');
    expect(el.querySelector('.notice')?.textContent).toContain('will not show invented numbers');
    expect(el.querySelectorAll('button').length).toBe(0);
    expect(el.textContent).not.toMatch(/\d{2,}/); // no figures at all
    expect(Array.from(el.querySelectorAll('.links a')).map((a) => a.getAttribute('href'))).toEqual(['/learn/subjects', '/learn/study-plan']);
  });

  it('profile shows the real signed-in account', async () => {
    const fixture = setup('profile');
    TestBed.inject(AuthService).user.set({ id: 'u1', name: 'Asha Rao', email: 'asha@example.com', phone: null, emailVerified: true, phoneVerified: false });
    http().expectOne(`${API_BASE_URL}/profile`).flush(profile('TS'));
    await flushMicrotasks(); fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).querySelector('.facts')!.textContent!;
    expect(text).toContain('Asha Rao');
    expect(text).toContain('asha@example.com');
    expect(text).toContain('Verified');
    expect(text).toContain('Not added');
    expect(text).toContain('TS EAPCET');
  });

  it('settings changes the exam through the profile API and reports a failure', async () => {
    const fixture = setup('settings');
    http().expectOne(`${API_BASE_URL}/profile`).flush(profile('AP'));
    await flushMicrotasks(); fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const select = el.querySelector('select')!;
    select.value = 'TS'; select.dispatchEvent(new Event('change'));
    await flushMicrotasks();
    const put = http().expectOne((r) => r.method === 'PUT' && r.url === `${API_BASE_URL}/profile/exam`);
    expect(put.request.body).toEqual({ exam: 'TS' });
    put.flush({ error: { code: 'X', message: 'Could not save your exam.' } }, { status: 500, statusText: 'Server Error' });
    await flushMicrotasks(); fixture.detectChanges();
    expect(el.querySelector('app-notice .text')?.textContent).toContain('Could not save your exam.');
  });

  it('feedback offers no form that would send words nowhere', () => {
    const fixture = setup('feedback');
    http().expectOne(`${API_BASE_URL}/profile`).flush(profile('AP'));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('textarea')).toBeNull();
    expect(el.querySelector('.notice')?.textContent).toContain('cannot be sent from here yet');
  });
});
