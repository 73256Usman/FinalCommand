"""Says who is signed in to Windows and which drives exist, and protects or opens data for that person.

One request per line: "who", "drives", "Protect <base64>" or "Unprotect <base64>". One base64 line answers
each, or "!" when Windows refused. The program ends with its input.
"""
import base64
import ctypes
import os
import sys
import winreg
from ctypes import wintypes


class Blob(ctypes.Structure):
    _fields_ = [("size", wintypes.DWORD), ("data", ctypes.c_void_p)]


kernel = ctypes.WinDLL("kernel32", use_last_error=True)
security = ctypes.WinDLL("advapi32", use_last_error=True)
crypt = ctypes.WinDLL("crypt32", use_last_error=True)
kernel.GetCurrentProcess.restype = wintypes.HANDLE
kernel.LocalFree.argtypes = [ctypes.c_void_p]
kernel.CloseHandle.argtypes = [wintypes.HANDLE]
security.OpenProcessToken.argtypes = [wintypes.HANDLE, wintypes.DWORD, ctypes.POINTER(wintypes.HANDLE)]
security.GetTokenInformation.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(wintypes.DWORD)]
security.ConvertSidToStringSidW.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p)]
for name in ("CryptProtectData", "CryptUnprotectData"):
    getattr(crypt, name).argtypes = [ctypes.POINTER(Blob), ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(Blob)]


def user():
    token, size = wintypes.HANDLE(), wintypes.DWORD()
    if not security.OpenProcessToken(kernel.GetCurrentProcess(), 8, ctypes.byref(token)):
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        security.GetTokenInformation(token, 1, None, 0, ctypes.byref(size))
        info = ctypes.create_string_buffer(size.value)
        if not security.GetTokenInformation(token, 1, info, size, ctypes.byref(size)):
            raise ctypes.WinError(ctypes.get_last_error())
        text = ctypes.c_void_p()
        if not security.ConvertSidToStringSidW(ctypes.cast(info, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.byref(text)):
            raise ctypes.WinError(ctypes.get_last_error())
        try:
            return ctypes.wstring_at(text)
        finally:
            kernel.LocalFree(text)
    finally:
        kernel.CloseHandle(token)


def who():
    with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Cryptography", 0, winreg.KEY_READ | winreg.KEY_WOW64_64KEY) as key:
        # The name of the account store is made from this exact text, line ending included.
        return (user() + "\r\n" + winreg.QueryValueEx(key, "MachineGuid")[0]).encode()


def seal(name, data):
    held = ctypes.create_string_buffer(data, len(data))
    given, made = Blob(len(data), ctypes.addressof(held)), Blob()
    # 1: never show a window. The data belongs to the signed-in person.
    if not getattr(crypt, name)(ctypes.byref(given), None, None, None, None, 1, ctypes.byref(made)):
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        return ctypes.string_at(made.data, made.size)
    finally:
        kernel.LocalFree(made.data)


for line in sys.stdin:
    try:
        action, _, value = line.strip().partition(" ")
        if action == "who":
            answer = who()
        elif action == "drives":
            answer = " ".join(os.listdrives()).encode()
        elif action in ("Protect", "Unprotect"):
            answer = seal(f"Crypt{action}Data", base64.b64decode(value, validate=True))
        else:
            raise ValueError(action)
        print(base64.b64encode(answer).decode(), flush=True)
    except (OSError, ValueError):
        print("!", flush=True)
