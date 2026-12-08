#include <windows.h>
#include <stdio.h>
#include <string.h>

extern const unsigned char openchat_exe[];
extern const unsigned int openchat_exe_len;

static int write_bytes(const char *path, const unsigned char *data, unsigned int len) {
    HANDLE file = CreateFileA(path, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    if (file == INVALID_HANDLE_VALUE) return 0;
    DWORD written = 0;
    BOOL ok = WriteFile(file, data, len, &written, NULL);
    CloseHandle(file);
    return ok && written == len;
}

int WINAPI WinMain(HINSTANCE instance, HINSTANCE previous, LPSTR command_line, int show) {
    (void)instance; (void)previous; (void)command_line; (void)show;
    char base[MAX_PATH];
    DWORD len = GetEnvironmentVariableA("LOCALAPPDATA", base, MAX_PATH);
    if (!len || len >= MAX_PATH) {
        MessageBoxA(NULL, "Could not locate the user application folder.", "OpenChat Setup", MB_ICONERROR);
        return 1;
    }
    char dir[MAX_PATH];
    char exe[MAX_PATH];
    char readme[MAX_PATH];
    snprintf(dir, sizeof(dir), "%s\\OpenChat", base);
    CreateDirectoryA(dir, NULL);
    snprintf(exe, sizeof(exe), "%s\\OpenChat.exe", dir);
    snprintf(readme, sizeof(readme), "%s\\README.txt", dir);
    if (!write_bytes(exe, openchat_exe, openchat_exe_len)) {
        MessageBoxA(NULL, "Could not install OpenChat.exe.", "OpenChat Setup", MB_ICONERROR);
        return 1;
    }
    const char *text =
        "OpenChat desktop client\r\n"
        "========================\r\n\r\n"
        "This native desktop client connects only to https://openchat.loca.lt\r\n"
        "No browser, webview, or embedded webpage is used.\r\n\r\n"
        "Run OpenChat.exe to start.\r\n";
    write_bytes(readme, (const unsigned char *)text, (unsigned int)strlen(text));
    ShellExecuteA(NULL, "open", exe, NULL, dir, SW_SHOWNORMAL);
    return 0;
}
