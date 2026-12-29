// Speaks lines of text with one voice. Built on qwentts.cpp (MIT).
//
// Start:  alfred-voice <talker.gguf> <sounds.gguf> <voice.spk> <voice.rvq> <words of the voice clip> [device]
// Input:  one line per job. "say <id> <text>", "stop", or "end". A closed input also ends the program.
// Output: frames of 1 byte kind, 4 bytes length (little endian) and the content.
//         'R' ready: device name, then its free memory in MiB before and after loading.  'A' sound: id as 4 bytes, then 16-bit mono samples at 24 kHz.
//         'E' end of a job: id, then "ok", "stopped" or the reason of a failure.
//         'X' the program cannot work: the reason.
#include "ggml-backend.h"
#include "qwen.h"
#include "rvq-file.h"
#include "utf8.h"

#include <atomic>
#include <condition_variable>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <iostream>
#include <mutex>
#include <string>
#include <thread>
#include <vector>
#ifdef _WIN32
#    include <fcntl.h>
#    include <io.h>
#endif

static std::mutex out_lock;
static void frame(char kind, const void * a, uint32_t na, const void * b = nullptr, uint32_t nb = 0) {
    std::lock_guard<std::mutex> hold(out_lock);
    const uint32_t n       = na + nb;
    unsigned char  head[5] = { (unsigned char) kind, (unsigned char) n, (unsigned char) (n >> 8), (unsigned char) (n >> 16), (unsigned char) (n >> 24) };
    bool ok = fwrite(head, 1, 5, stdout) == 5 && fwrite(a, 1, na, stdout) == na && (!nb || fwrite(b, 1, nb, stdout) == nb) && fflush(stdout) == 0;
    // Nobody listens any more. Leave at once, so that no graphics memory stays taken.
    if (!ok) _Exit(0);
}
static int fail(const std::string & why) {
    frame('X', why.data(), (uint32_t) why.size());
    return 1;
}

struct Job { uint32_t id; std::string text; uint64_t turn; };
static std::mutex              jobs_lock;
static std::condition_variable jobs_wait;
static std::deque<Job>         jobs;
static std::atomic<uint64_t>   turn{ 1 };
static std::atomic<bool>       closed{ false };

static void read_input() {
    std::string line;
    while (std::getline(std::cin, line)) {
        while (!line.empty() && line.back() == '\r') line.pop_back();
        if (line == "end") break;
        if (line == "stop") {
            std::lock_guard<std::mutex> hold(jobs_lock);
            turn++;
            // The jobs that wait are still answered with "stopped", so that nobody waits for them forever.
        } else if (line.rfind("say ", 0) == 0) {
            const size_t gap = line.find(' ', 4);
            if (gap == std::string::npos || gap + 1 >= line.size()) continue;
            std::lock_guard<std::mutex> hold(jobs_lock);
            jobs.push_back({ (uint32_t) std::strtoul(line.c_str() + 4, nullptr, 10), line.substr(gap + 1), turn.load() });
        }
        jobs_wait.notify_one();
    }
    {
        std::lock_guard<std::mutex> hold(jobs_lock);
        closed = true;
        turn++;
    }
    jobs_wait.notify_one();
}

static bool on_sound(const float * x, int n, void * user) {
    const Job *          j = (const Job *) user;
    std::vector<int16_t> pcm((size_t) n);
    for (int i = 0; i < n; i++) {
        const float v   = x[i] < -1.0f ? -1.0f : x[i] > 1.0f ? 1.0f : x[i];
        pcm[(size_t) i] = (int16_t) (v * 32767.0f);
    }
    if (turn != j->turn) return false;
    frame('A', &j->id, 4, pcm.data(), (uint32_t) (pcm.size() * 2));
    return true;
}
static bool on_cancel(void * user) { return turn != ((const Job *) user)->turn; }

static long free_mib(const char * name) {
    ggml_backend_dev_t d = name ? ggml_backend_dev_by_name(name) : nullptr;
    size_t             left = 0, all = 0;
    if (d) ggml_backend_dev_memory(d, &left, &all);
    return (long) (left >> 20);
}

int main(int argc, char ** argv) {
    utf8_init(&argc, &argv);
#ifdef _WIN32
    _setmode(_fileno(stdout), _O_BINARY);
#endif
    if (argc < 6) return fail("usage");
    qt_init_params ip;
    qt_init_default_params(&ip);
    ip.talker_path = argv[1];
    ip.codec_path  = argv[2];
    ip.max_batch   = 1;
    if (argc > 6 && argv[6][0]) ip.device = argv[6];
    ggml_backend_load_all();
    if (ip.device && !ggml_backend_dev_by_name(ip.device)) return fail("no card");
    const long   before = free_mib(ip.device);
    qt_context * q      = qt_init(&ip);
    if (!q) return fail(std::string("load: ") + qt_last_error());

    std::vector<float> spk;
    if (FILE * f = utf8_fopen(argv[3], "rb")) {
        float v;
        while (fread(&v, 4, 1, f) == 1) spk.push_back(v);
        fclose(f);
    }
    std::vector<int32_t> codes;
    int                  frames = 0;
    if (spk.empty() || !rvq_read_file(argv[4], qt_num_codebooks(q), 11, codes, &frames) || frames > 200) return fail("voice files");

    auto speak = [&](Job & j, bool quiet) {
        qt_tts_params p;
        qt_tts_default_params(&p);
        p.text           = j.text.c_str();
        p.lang           = "english";
        p.ref_text       = argv[5];
        p.ref_spk_emb    = spk.data();
        p.ref_spk_dim    = (int) spk.size();
        p.ref_codes      = codes.data();
        p.ref_T          = frames;
        p.seed           = 5;
        // 12.5 steps are one second. The voice memory holds 512 steps, and the clip needs its own and ten more.
        // Past the end the engine would stop the whole program.
        p.max_new_tokens = 496 - frames;
        p.cancel         = on_cancel;
        p.cancel_user_data   = &j;
        p.on_chunk           = quiet ? [](const float *, int, void *) { return true; } : on_sound;
        p.on_chunk_user_data = &j;
        qt_audio a{};
        const qt_status s = qt_synthesize(q, &p, &a);
        qt_audio_free(&a);
        return s;
    };
    std::thread(read_input).detach();
    // The first run prepares the card. It is done here, so that the first real sentence does not wait for it.
    Job warm{ 0, "Yes.", turn.load() };
    if (qt_status s = speak(warm, true); s != QT_STATUS_OK && s != QT_STATUS_CANCELLED) return fail(std::string("first run: ") + qt_last_error());
    const std::string ready = std::string(ip.device ? ip.device : "auto") + " " + std::to_string(before) + " " + std::to_string(free_mib(ip.device));
    frame('R', ready.data(), (uint32_t) ready.size());

    for (;;) {
        Job j;
        {
            std::unique_lock<std::mutex> hold(jobs_lock);
            jobs_wait.wait(hold, [] { return closed || !jobs.empty(); });
            if (closed) break;
            j = jobs.front();
            jobs.pop_front();
        }
        std::string end = "stopped";
        if (j.turn == turn) {
            const qt_status s = speak(j, false);
            end = j.turn != turn || s == QT_STATUS_CANCELLED ? "stopped" : s == QT_STATUS_OK ? "ok" : s == QT_STATUS_OOM ? "memory" : std::string("error: ") + qt_last_error();
        }
        frame('E', &j.id, 4, end.data(), (uint32_t) end.size());
    }
    qt_free(q);
    // The reader still waits for input, so the program ends without it.
    fflush(stdout);
    _Exit(0);
}
