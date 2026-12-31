// tests3-c: explosive_fit.c (sig24) with two additions: inputs to leave out, and each judged row's chance written to a file
// so the gain per date can be worked out. cc -O2 -o round3c_fit round3c_fit.c -lm; round3c_fit <rows> <judge month> <0 or 1: which target> <out> [input numbers to leave out]
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
enum { D = 21 };
typedef struct { int m, free, y[2]; double x[20]; } Row;
typedef struct { double p; int y; } PY;
static int up(const void *a, const void *b) { double d = ((const PY *)a)->p - ((const PY *)b)->p; return d < 0 ? -1 : d > 0; }
static double sig(double z) { return 1 / (1 + exp(-z)); }
static double loss(const Row *r, int n, int M, int k, const double *w, const double *mu, const double *sd) {
  double L = 0; for (int j = 1; j < D; j++) L += w[j] * w[j] / 2;
  for (int i = 0; i < n; i++) if (r[i].free <= M) {
    double e = w[0]; for (int j = 0; j < 20; j++) e += w[j + 1] * (r[i].x[j] - mu[j]) / sd[j];
    L += (e > 0 ? e + log1p(exp(-e)) : log1p(exp(e))) - r[i].y[k] * e;
  }
  return L;
}
static void fit(const Row *r, int n, int M, int k, double *w, double *mu, double *sd) {
  double cnt = 0, y = 0; memset(mu, 0, 160); memset(sd, 0, 160);
  for (int i = 0; i < n; i++) if (r[i].free <= M) { cnt++; y += r[i].y[k]; for (int j = 0; j < 20; j++) mu[j] += r[i].x[j]; }
  for (int j = 0; j < 20; j++) mu[j] /= cnt;
  for (int i = 0; i < n; i++) if (r[i].free <= M) for (int j = 0; j < 20; j++) sd[j] += pow(r[i].x[j] - mu[j], 2);
  for (int j = 0; j < 20; j++) { sd[j] = sqrt(sd[j] / (cnt - 1)); if (!(sd[j] > 0)) sd[j] = 1; }
  memset(w, 0, D * sizeof *w); w[0] = log(y / (cnt - y));
  for (int it = 0; it < 40; it++) {
    double g[D] = {0}, H[D][D + 1] = {{0}};
    for (int i = 0; i < n; i++) if (r[i].free <= M) {
      double z[D]; z[0] = 1; double e = w[0];
      for (int j = 0; j < 20; j++) { z[j + 1] = (r[i].x[j] - mu[j]) / sd[j]; e += w[j + 1] * z[j + 1]; }
      double p = sig(e), q = p * (1 - p);
      for (int a = 0; a < D; a++) { g[a] += z[a] * (r[i].y[k] - p); for (int b = a; b < D; b++) H[a][b] += q * z[a] * z[b]; }
    }
    for (int a = 0; a < D; a++) { for (int b = 0; b < a; b++) H[a][b] = H[b][a]; if (a) { H[a][a] += 1; g[a] -= w[a]; } H[a][D] = g[a]; }
    for (int a = 0; a < D; a++) for (int b = 0; b < D; b++) if (b != a) { double f = H[b][a] / H[a][a]; for (int c = a; c <= D; c++) H[b][c] -= f * H[a][c]; }
    // the full Newton step can overshoot, so it is halved until the penalised loss falls
    double step[D], from[D], top = 0, was = loss(r, n, M, k, w, mu, sd), t = 1;
    for (int a = 0; a < D; a++) { step[a] = H[a][D] / H[a][a]; from[a] = w[a]; }
    for (int h = 0; h < 40; h++, t /= 2) { for (int a = 0; a < D; a++) w[a] = from[a] + t * step[a]; if (loss(r, n, M, k, w, mu, sd) <= was) break; }
    for (int a = 0; a < D; a++) if (fabs(w[a] - from[a]) > top) top = fabs(w[a] - from[a]);
    if (it == 39) fprintf(stderr, "month %d did not settle: %g\n", M, top);
    if (top < 1e-8) break;
  }
}
int main(int c, char **v) {
  FILE *f = fopen(v[1], "rb"); fseek(f, 0, SEEK_END); int n = ftell(f) / sizeof(Row); rewind(f);
  Row *r = malloc((size_t)n * sizeof *r); if (fread(r, sizeof *r, n, f) != (size_t)n) return 1;
  int J = atoi(v[2]), only = atoi(v[3]), last = 0; FILE *o = fopen(v[4], "wb");
  for (int a = 5; a < c; a++) for (int i = 0; i < n; i++) r[i].x[atoi(v[a])] = 0; // a constant input gets no weight
   for (int i = 0; i < n; i++) if (r[i].m > last) last = r[i].m;
  double *raw = malloc(n * sizeof *raw), *cal = malloc(n * sizeof *cal); PY *q = malloc(n * sizeof *q);
  for (int k = only; k <= only; k++) {
    for (int i = 0; i < n; i++) raw[i] = cal[i] = -1;
    double S[3] = {0}, gains[400]; int ng = 0, N = 0, hits = 0, first = -1;
    for (int M = 0; M <= last; M++) {
      int seen[2000] = {0}, nm = 0, tr = 0; double y = 0;
      for (int i = 0; i < n; i++) if (r[i].free <= M) { tr++; y += r[i].y[k]; if (!seen[r[i].m]++) nm++; }
      if (nm < 12) continue;
      if (first < 0) first = M;
      double w[D], mu[20], sd[20]; fit(r, n, M, k, w, mu, sd);
      int nq = 0;
      for (int i = 0; i < n; i++) {
        if (r[i].m == M) { double e = w[0]; for (int j = 0; j < 20; j++) e += w[j + 1] * (r[i].x[j] - mu[j]) / sd[j]; raw[i] = sig(e); }
        else if (raw[i] >= 0 && r[i].free <= M && r[i].m >= M - 12) q[nq++] = (PY){raw[i], r[i].y[k]};
      }
      qsort(q, nq, sizeof *q, up);
      double *lo = malloc((nq + 1) * sizeof(double)), *hi = malloc((nq + 1) * sizeof(double)), *s = malloc((nq + 1) * sizeof(double)), *m = malloc((nq + 1) * sizeof(double)); int B = 0;
      for (int i = 0; i < nq; i++) { lo[B] = hi[B] = q[i].p; s[B] = q[i].y; m[B++] = 1; while (B > 1 && s[B - 2] * m[B - 1] >= s[B - 1] * m[B - 2]) { hi[B - 2] = hi[B - 1]; s[B - 2] += s[B - 1]; m[B - 2] += m[B - 1]; B--; } }
      double a = 0, b0 = 0, base = y / tr; int cm = 0;
      for (int i = 0; i < n; i++) if (r[i].m == M) {
        double p = raw[i];
        if (nq >= 500) {
          int j = 0; while (j < B - 1 && lo[j + 1] <= p) j++;
          double here = s[j] / m[j];
          if (p > hi[j] && j < B - 1) here += (s[j + 1] / m[j + 1] - here) * (p - hi[j]) / (lo[j + 1] - hi[j]);
          p = fmin(.999, fmax(.001, here));
        }
        cal[i] = p; a += pow(p - r[i].y[k], 2); b0 += pow(base - r[i].y[k], 2); cm++;
        if (M >= J) { S[0] += pow(p - r[i].y[k], 2); S[1] += pow(base - r[i].y[k], 2); S[2] += p; N++; hits += r[i].y[k]; }
      }
      if (M >= J && cm) gains[ng++] = (b0 - a) / cm;
      free(lo); free(hi); free(s); free(m);
    }
    fwrite(cal, sizeof *cal, n, o); fclose(o);
    int nq = 0; for (int i = 0; i < n; i++) if (r[i].m >= J && cal[i] >= 0) q[nq++] = (PY){cal[i], r[i].y[k]};
    qsort(q, nq, sizeof *q, up);
    double rank = 0, top = 0; for (int i = 0; i < nq;) { int j = i, h = 0; while (j < nq && q[j].p == q[i].p) h += q[j++].y; rank += h * ((i + j + 1) / 2.0); i = j; }
    for (int i = nq - nq / 10; i < nq; i++) top += q[i].y;
    double mean = 0, var = 0; for (int i = 0; i < ng; i++) mean += gains[i] / ng;
    for (int L = 0; L <= 3; L++) for (int i = L; i < ng; i++) var += (L ? 2 * (1 - L / 4.0) : 1) * (gains[i] - mean) * (gains[i - L] - mean) / ng;
    printf("%s judged rows %d months %d hits %d rate %.6f | chance: error %.6f mean %.6f AUC %.4f top tenth %.4f | base error %.6f | gain a month %.6f t %.3f | first predicted month %d\n",
      k ? "15%% in 5" : "25%% in 10", N, ng, hits, (double)hits / N, S[0] / N, S[2] / N, (rank - (double)hits * (hits + 1) / 2) / ((double)hits * (N - hits)), top / (nq / 10), S[1] / N, mean, mean / sqrt(var / ng), first);
  }
}
