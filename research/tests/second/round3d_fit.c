// tests3-d, second program, the fits: month by month, a chance from several inputs on rows whose outcome was known before
// the month. The step is halved until the penalised error falls. Written apart from the site's fit.
// cc -O2 -o round3d_fit round3d_fit.c -lm; round3d_fit <rows> <inputs k> <penalty> <out> [full]   (full: the older fault put back)
// a row: k inputs, month, first month it may teach, 0 or 1; out: per row the chance and the plain share so far (-1: not predicted)
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static int K, N; static double *R, pen;
#define X(i) (R + (size_t)(i) * (K + 3))
static double at(const double *w, const double *x) { double e = w[0]; for (int j = 0; j < K; j++) e += w[j + 1] * x[j]; return e; }
static double sig(double e) { return e > 0 ? 1 / (1 + exp(-e)) : exp(e) / (1 + exp(e)); }
static double cost(const int *t, int n, const double *w) {
  double L = 0; for (int j = 1; j <= K; j++) L += pen * w[j] * w[j] / 2;
  for (int q = 0; q < n; q++) { const double *x = X(t[q]); double e = at(w, x); L += (e > 0 ? e + log1p(exp(-e)) : log1p(exp(e))) - x[K + 2] * e; }
  return L;
}
static int fit(const int *t, int n, double *w, int full) {
  int D = K + 1, halved = 0; double H[40][41], y = 0; for (int q = 0; q < n; q++) y += X(t[q])[K + 2];
  memset(w, 0, D * sizeof *w); w[0] = log(y / (n - y)); double now = cost(t, n, w);
  for (int it = 0; it < 60; it++) {
    memset(H, 0, sizeof H);
    for (int q = 0; q < n; q++) {
      const double *x = X(t[q]); double p = sig(at(w, x)), v = p * (1 - p), miss = x[K + 2] - p, z[40]; z[0] = 1; memcpy(z + 1, x, K * sizeof *z);
      for (int a = 0; a < D; a++) if (z[a] != 0) { H[a][D] += miss * z[a]; for (int b = a; b < D; b++) H[a][b] += v * z[a] * z[b]; }
    }
    for (int a = 0; a < D; a++) { for (int b = 0; b < a; b++) H[a][b] = H[b][a]; if (a) { H[a][a] += pen; H[a][D] -= pen * w[a]; } }
    for (int c = 0; c < D; c++) {
      int p = c; for (int r = c + 1; r < D; r++) if (fabs(H[r][c]) > fabs(H[p][c])) p = r;
      if (fabs(H[p][c]) < 1e-12) return full ? halved : -1;                 // the older fault, planted, ends here: its last weights stand
      if (p != c) for (int j = 0; j <= D; j++) { double s = H[c][j]; H[c][j] = H[p][j]; H[p][j] = s; }
      for (int r = 0; r < D; r++) if (r != c) { double f = H[r][c] / H[c][c]; for (int j = c; j <= D; j++) H[r][j] -= f * H[c][j]; }
    }
    double top = 0, from[40], s = 1; memcpy(from, w, sizeof(double) * D);
    for (int h = 0; h < 50; h++, s /= 2) {
      for (int a = 0; a < D; a++) w[a] = from[a] + s * H[a][D] / H[a][a];
      double e = cost(t, n, w); if (full || e <= now * (1 + 1e-12)) { now = e; break; }
      halved++;
    }
    for (int a = 0; a < D; a++) top = fmax(top, fabs(w[a] - from[a]));
    if (top < 1e-8) return halved;
  }
  return full ? halved : -1;
}
int main(int c, char **v) {
  K = atoi(v[2]); pen = atof(v[3]); int full = c > 5; FILE *f = fopen(v[1], "rb"); fseek(f, 0, SEEK_END); N = ftell(f) / ((K + 3) * sizeof(double)); rewind(f);
  R = malloc((size_t)N * (K + 3) * sizeof(double)); if (fread(R, (K + 3) * sizeof(double), N, f) != (size_t)N) return 1; fclose(f);
  double *o = malloc((size_t)N * 2 * sizeof *o), w[40]; int *t = malloc(N * sizeof *t), last = 0, shorter = 0, fits = 0;
  for (int i = 0; i < 2 * N; i++) o[i] = -1;
  for (int i = 0; i < N; i++) if (X(i)[K] > last) last = X(i)[K];
  for (int M = 0; M <= last; M++) {
    int n = 0, any = 0; double y = 0;
    for (int i = 0; i < N; i++) { if (X(i)[K] == M) any = 1; if (X(i)[K] < M && X(i)[K + 1] <= M) { t[n++] = i; y += X(i)[K + 2]; } }
    if (!any || y < 1 || y >= n) continue;
    int h = fit(t, n, w, full); if (h < 0) { fprintf(stderr, "month %d did not settle\n", M); return 2; }
    fits++; shorter += h > 0;
    for (int i = 0; i < N; i++) if (X(i)[K] == M) { o[2 * i] = sig(at(w, X(i))); o[2 * i + 1] = y / n; }
  }
  f = fopen(v[4], "wb"); fwrite(o, sizeof *o, 2 * (size_t)N, f); fclose(f); printf("%d fits, %d with a shorter step\n", fits, shorter); return 0;
}
