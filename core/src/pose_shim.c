#define _POSIX_C_SOURCE 200809L
// Thin wrapper over the ONNX Runtime C API for one model: MoveNet single-pose.
// In: 192x192 RGB as int32. Out: 17 keypoints of (y, x, confidence).
#include <onnxruntime_c_api.h>
#include <stdio.h>
#include <stdlib.h>

#define SIDE 192
#define OUT_LEN (17 * 3)

typedef struct {
    const OrtApi *api;
    OrtEnv *env;
    OrtSession *session;
    OrtMemoryInfo *mem;
    char *in_name, *out_name;
} Pose;

static int failed(const OrtApi *api, OrtStatus *st, char *err, size_t n) {
    if (!st) return 0;
    snprintf(err, n, "%s", api->GetErrorMessage(st));
    api->ReleaseStatus(st);
    return 1;
}

void pose_free(Pose *p) {
    if (!p) return;
    OrtAllocator *alloc = NULL;
    OrtStatus *st = p->api->GetAllocatorWithDefaultOptions(&alloc);
    if (st) p->api->ReleaseStatus(st);
    if (alloc) {
        if (p->in_name) alloc->Free(alloc, p->in_name);
        if (p->out_name) alloc->Free(alloc, p->out_name);
    }
    if (p->mem) p->api->ReleaseMemoryInfo(p->mem);
    if (p->session) p->api->ReleaseSession(p->session);
    if (p->env) p->api->ReleaseEnv(p->env);
    free(p);
}

Pose *pose_new(const char *model, char *err, size_t n) {
    // ONNX Runtime reports usage to Microsoft unless this is set before it starts.
    setenv("ORT_DISABLE_TELEMETRY", "1", 1);
    const OrtApi *api = OrtGetApiBase()->GetApi(ORT_API_VERSION);
    Pose *p = api ? calloc(1, sizeof *p) : NULL;
    if (!p) {
        snprintf(err, n, "ONNX Runtime could not start");
        return NULL;
    }
    p->api = api;
    OrtSessionOptions *opts = NULL;
    OrtAllocator *alloc = NULL;
    int bad = failed(api, api->CreateEnv(ORT_LOGGING_LEVEL_ERROR, "headrise", &p->env), err, n) ||
              failed(api, api->DisableTelemetryEvents(p->env), err, n) ||
              failed(api, api->CreateSessionOptions(&opts), err, n) ||
              failed(api, api->SetIntraOpNumThreads(opts, 2), err, n) ||
              failed(api, api->CreateSession(p->env, model, opts, &p->session), err, n) ||
              failed(api, api->CreateCpuMemoryInfo(OrtArenaAllocator, OrtMemTypeDefault, &p->mem), err, n) ||
              failed(api, api->GetAllocatorWithDefaultOptions(&alloc), err, n) ||
              failed(api, api->SessionGetInputName(p->session, 0, alloc, &p->in_name), err, n) ||
              failed(api, api->SessionGetOutputName(p->session, 0, alloc, &p->out_name), err, n);
    if (opts) api->ReleaseSessionOptions(opts);
    if (bad) {
        pose_free(p);
        return NULL;
    }
    return p;
}

int pose_run(Pose *p, int32_t *rgb, float *out, char *err, size_t n) {
    const OrtApi *api = p->api;
    const int64_t shape[] = {1, SIDE, SIDE, 3};
    OrtValue *in = NULL, *res = NULL;
    OrtTensorTypeAndShapeInfo *info = NULL;
    size_t len = 0;
    float *data = NULL;
    const char *ins[] = {p->in_name}, *outs[] = {p->out_name};
    int bad = failed(api, api->CreateTensorWithDataAsOrtValue(p->mem, rgb, SIDE * SIDE * 3 * sizeof *rgb, shape, 4,
                                                              ONNX_TENSOR_ELEMENT_DATA_TYPE_INT32, &in), err, n) ||
              failed(api, api->Run(p->session, NULL, ins, (const OrtValue *const *)&in, 1, outs, 1, &res), err, n) ||
              failed(api, api->GetTensorTypeAndShape(res, &info), err, n) ||
              failed(api, api->GetTensorShapeElementCount(info, &len), err, n) ||
              failed(api, api->GetTensorMutableData(res, (void **)&data), err, n);
    if (!bad && len != OUT_LEN) {
        snprintf(err, n, "unexpected model output size %zu", len);
        bad = 1;
    }
    if (!bad)
        for (size_t i = 0; i < OUT_LEN; i++) out[i] = data[i];
    if (info) api->ReleaseTensorTypeAndShapeInfo(info);
    if (res) api->ReleaseValue(res);
    if (in) api->ReleaseValue(in);
    return bad;
}
