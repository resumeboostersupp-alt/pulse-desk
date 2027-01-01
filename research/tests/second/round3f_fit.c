// tests3-f, second program, the fits of the combined drivers model: for each month, a chance from K inputs fitted on rows
// of earlier months whose outcome was known before it, beside the plain share and a chance from one input alone, and the
// 10, 50 and 90 in 100 marks of the move by thirds of the fitted score. The step is halved while it makes the error worse.
// cc -O2 -o round3f_fit round3f_fit.c -lm; round3f_fit <rows> <out> [peek]   (peek, a planted mistake: the month itself is let in)
// a row: K inputs (NaN: missing), month, then for each horizon the month from which it may teach and the return
// out, per row and horizon: chance, plain share, momentum's chance, low, middle and high mark (NaN: not predicted)
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
enum { K = 21, H = 4, W = K + 1 + 2 * H, MOM = 2, VOL = 6 };
static const int DAYS[H] = {1, 5, 10, 30};
static double *R, mean[K], dev[K]; static int N, *t, n, hz, first;
static double Y(int i) { return R[(size_t)i * W + K + 2 + 2 * hz] > 0; }
static double z(int i, int j) { double x = R[(size_t)i * W + j]; return isnan(x) ? 0 : (x - mean[j]) / dev[j]; }
static double sig(double e) { return e > 0 ? 1 / (1 + exp(-e)) : exp(e) / (1 + exp(e)); }
static double score(const double *w, int i, const int *c, int k) { double e = w[0]; for (int j = 0; j < k; j++) e += w[j + 1] * z(i, c[j]); return e; }
static double cost(const double *w, const int *c, int k) {
  double L = 0; for (int j = 1; j <= k; j++) L += w[j] * w[j] / 2;
  for (int q = 0; q < n; q++) { double e = score(w, t[q], c, k); L += (e > 0 ? e + log1p(exp(-e)) : log1p(exp(e))) - Y(t[q]) * e; }
  return L;
}
static void fit(double *w, const int *c, int k) {
  int D = k + 1; static double A[K + 1][K + 2]; double y = 0, v[K + 1], from[K + 1]; for (int q = 0; q < n; q++) y += Y(t[q]);
  memset(w, 0, D * sizeof *w); w[0] = log(y / (n - y)); double now = cost(w, c, k);
  for (int it = 0; it < 80; it++) {
    memset(A, 0, sizeof A);
    for (int q = 0; q < n; q++) {
      v[0] = 1; double e = w[0]; for (int j = 0; j < k; j++) { v[j + 1] = z(t[q], c[j]); e += w[j + 1] * v[j + 1]; }
      double p = sig(e), s = p * (1 - p), miss = Y(t[q]) - p;
      for (int a = 0; a < D; a++) { A[a][D] += miss * v[a]; double f = s * v[a]; for (int b = a; b < D; b++) A[a][b] += f * v[b]; }
    }
    for (int a = 0; a < D; a++) { for (int b = 0; b < a; b++) A[a][b] = A[b][a]; if (a) { A[a][a] += 1; A[a][D] -= w[a]; } }
    for (int r = 0; r < D; r++) {
      int p = r; for (int q = r + 1; q < D; q++) if (fabs(A[q][r]) > fabs(A[p][r])) p = q;
      if (p != r) for (int j = 0; j <= D; j++) { double x = A[r][j]; A[r][j] = A[p][j]; A[p][j] = x; }
      for (int q = 0; q < D; q++) if (q != r) { double f = A[q][r] / A[r][r]; for (int j = r; j <= D; j++) A[q][j] -= f * A[r][j]; }
    }
    memcpy(from, w, sizeof from > D * sizeof *w ? D * sizeof *w : sizeof from); double top = 0;
    for (double s = 1;; s /= 2) { for (int a = 0; a < D; a++) w[a] = from[a] + s * A[a][D] / A[a][a]; double e = cost(w, c, k); if (e <= now * (1 + 1e-12)) { now = e; break; } if (s < 1e-12) { fprintf(stderr, "no step helps\n"); exit(2); } }
    for (int a = 0; a < D; a++) top = fmax(top, fabs(w[a] - from[a]));
    if (top < 1e-7) return;
  }
  fprintf(stderr, "did not settle\n"); exit(2);
}
static int up(const void *a, const void *b) { double x = *(double *)a, y = *(double *)b; return (x > y) - (x < y); }
static double mark(const double *a, int m, double q) { double p = (m - 1) * q; int i = p; return i + 1 < m ? a[i] + (a[i + 1] - a[i]) * (p - i) : a[i]; }
int main(int argc, char **v) {
  int peek = argc > 3; FILE *f = fopen(v[1], "rb"); fseek(f, 0, SEEK_END); N = ftell(f) / (W * sizeof(double)); rewind(f); R = malloc((size_t)N * W * sizeof(double));
  if (fread(R, W * sizeof(double), N, f) != (size_t)N) return 1; fclose(f); t = malloc(N * sizeof *t);
  float *o = malloc((size_t)N * H * 6 * sizeof *o); for (size_t i = 0; i < (size_t)N * H * 6; i++) o[i] = NAN;
  double *s = malloc(N * sizeof *s), *so = malloc(N * sizeof *s), *g[3]; for (int i = 0; i < 3; i++) g[i] = malloc(N * sizeof(double));
#define MON(i) R[(size_t)(i) * W + K]
  int last = 0, all[K], one[1] = {MOM}; for (int j = 0; j < K; j++) all[j] = j; for (int i = 0; i < N; i++) if (MON(i) > last) last = MON(i);
  for (first = 0; first <= last; first++) { char seen[999] = {0}; int c = 0; for (int i = 0; i < N; i++) if (MON(i) < first && R[(size_t)i * W + K + 1 + 2 * (H - 1)] <= first && !seen[(int)MON(i)]) { seen[(int)MON(i)] = 1; c++; } if (c >= 12) break; }
  for (hz = 0; hz < H; hz++) for (int M = first; M <= last; M++) {
    n = 0; for (int i = 0; i < N; i++) if ((MON(i) < M && R[(size_t)i * W + K + 1 + 2 * hz] <= M) || (peek && MON(i) <= M)) t[n++] = i;
    for (int j = 0; j < K; j++) {
      double a = 0, b = 0; int c = 0; for (int q = 0; q < n; q++) { double x = R[(size_t)t[q] * W + j]; if (!isnan(x)) { a += x; c++; } }
      mean[j] = c ? a / c : 0; for (int q = 0; q < n; q++) { double x = R[(size_t)t[q] * W + j]; if (!isnan(x)) b += (x - mean[j]) * (x - mean[j]); } dev[j] = c ? sqrt(b / c) : 1; if (!(dev[j] > 1e-12)) dev[j] = 1;
    }
    double w[K + 1], m[2], share = 0; for (int q = 0; q < n; q++) share += Y(t[q]) / n; fit(w, all, K); fit(m, one, 1);
    int k = 0, c[3] = {0}; for (int q = 0; q < n; q++) if (R[(size_t)t[q] * W + VOL] > 0) so[k++] = score(w, t[q], all, K); memcpy(s, so, k * sizeof *s); qsort(so, k, sizeof *so, up);
    double c1 = mark(so, k, 1 / 3.0), c2 = mark(so, k, 2 / 3.0), L[3][3], root = sqrt(DAYS[hz]); k = 0;
    for (int q = 0; q < n; q++) { const double *r = R + (size_t)t[q] * W; if (r[VOL] > 0) { int b = (s[k] > c1) + (s[k] > c2); k++; g[b][c[b]++] = r[K + 2 + 2 * hz] / (r[VOL] * root); } }
    for (int b = 0; b < 3; b++) { qsort(g[b], c[b], sizeof(double), up); L[b][0] = mark(g[b], c[b], 0.1); L[b][1] = mark(g[b], c[b], 0.5); L[b][2] = mark(g[b], c[b], 0.9); }
    for (int i = 0; i < N; i++) if (MON(i) == M) {
      float *q = o + ((size_t)i * H + hz) * 6; double e = score(w, i, all, K), x = R[(size_t)i * W + VOL] * root; int b = (e > c1) + (e > c2); q[0] = sig(e); q[1] = share; q[2] = sig(score(m, i, one, 1)); if (x > 0) for (int j = 0; j < 3; j++) q[3 + j] = L[b][j] * x;
    }
  }
  f = fopen(v[2], "wb"); fwrite(o, 6 * H * sizeof *o, N, f); fclose(f); printf("%d rows, first month %d, last %d\n", N, first, last); return 0;
}
