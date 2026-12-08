/* OpenChat launcher: native ELF that embeds the GTK client and dynamically
   binds to the system CPython (no link-time libpython dependency). */
#include <dlfcn.h>
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

extern unsigned char openchat_app_py[];
extern unsigned int openchat_app_py_len;

typedef void (*py_initialize_t)(void);
typedef void *(*py_import_add_module_t)(const char *);
typedef void *(*py_module_get_dict_t)(void *);
typedef void *(*py_run_string_flags_t)(const char *, int, void *, void *, void *);
typedef void (*py_err_print_t)(void);
typedef int (*py_finalize_ex_t)(void);

static int run_fallback(void) {
    const char *cache = getenv("XDG_CACHE_HOME");
    const char *home = getenv("HOME");
    char dir[3000];
    char path[4096];
    if (cache && *cache) snprintf(dir, sizeof(dir), "%s/openchat", cache);
    else if (home && *home) snprintf(dir, sizeof(dir), "%s/.cache/openchat", home);
    else snprintf(dir, sizeof(dir), "/tmp/openchat");
    if (mkdir(dir, 0700) != 0 && errno != EEXIST) {
        fprintf(stderr, "OpenChat: cannot create %s (errno %d).\n", dir, errno);
        return 1;
    }
    snprintf(path, sizeof(path), "%s/openchat_app.py", dir);
    FILE *file = fopen(path, "wb");
    if (!file) {
        fprintf(stderr, "OpenChat: cannot write %s (errno %d).\n", path, errno);
        return 1;
    }
    fwrite(openchat_app_py, 1, openchat_app_py_len, file);
    fclose(file);
    execlp("python3", "python3", path, (char *)NULL);
    execlp("python", "python", path, (char *)NULL);
    fprintf(stderr, "OpenChat: python3 was not found on PATH.\n");
    return 1;
}

int main(void) {
    const char *sonames[] = {
        "libpython3.13.so.1.0", "libpython3.12.so.1.0", "libpython3.11.so.1.0",
        "libpython3.10.so.1.0", "libpython3.9.so.1.0", "libpython3.so", NULL
    };
    void *handle = NULL;
    for (int i = 0; sonames[i]; i++) {
        handle = dlopen(sonames[i], RTLD_NOW | RTLD_GLOBAL);
        if (handle) break;
    }
    if (!handle) {
        return run_fallback();
    }

    py_initialize_t py_initialize = (py_initialize_t)dlsym(handle, "Py_Initialize");
    py_import_add_module_t add_module = (py_import_add_module_t)dlsym(handle, "PyImport_AddModule");
    py_module_get_dict_t get_dict = (py_module_get_dict_t)dlsym(handle, "PyModule_GetDict");
    py_run_string_flags_t run_string = (py_run_string_flags_t)dlsym(handle, "PyRun_StringFlags");
    py_err_print_t err_print = (py_err_print_t)dlsym(handle, "PyErr_Print");
    py_finalize_ex_t finalize = (py_finalize_ex_t)dlsym(handle, "Py_FinalizeEx");
    if (!py_initialize || !add_module || !get_dict || !run_string) {
        fprintf(stderr, "OpenChat: the Python runtime is missing required symbols.\n");
        return 1;
    }

    py_initialize();
    void *main_module = add_module("__main__");
    void *globals = main_module ? get_dict(main_module) : NULL;
    if (!globals) {
        if (err_print) err_print();
        return 1;
    }
    /* 257 == Py_file_input */
    void *result = run_string((const char *)openchat_app_py, 257, globals, globals, NULL);
    int rc = 0;
    if (!result) {
        if (err_print) err_print();
        else fprintf(stderr, "OpenChat: the embedded client failed to start.\n");
        rc = 1;
    }
    if (finalize) finalize();
    return rc;
}
