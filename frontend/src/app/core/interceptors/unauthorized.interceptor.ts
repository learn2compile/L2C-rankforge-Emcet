import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';
import { AuthService } from '../services/auth.service';

/**
 * If the API says the session is gone (401) on a data request, clear local user state and send the
 * student to sign in, returning them to the page they were on. /auth/* calls are excluded because
 * a 401 there is an ordinary "wrong password" style answer handled by the auth screens.
 */
export const unauthorizedInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return next(request).pipe(
    catchError((error: unknown) => {
      const isApi = request.url.startsWith(API_BASE_URL) && !request.url.startsWith(`${API_BASE_URL}/auth/`);
      if (isApi && error instanceof HttpErrorResponse && error.status === 401) {
        auth.user.set(null);
        void router.navigate(['/auth/login'], { queryParams: { returnUrl: router.url } });
      }
      return throwError(() => error);
    }),
  );
};
