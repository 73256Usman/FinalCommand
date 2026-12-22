"""Real memory use of every graphics card, whatever the brand. Prints JSON.
The card list of the engine only sees its own program, so a game or another model goes unnoticed.
Windows counts all programs together. The English counter name works on every Windows language."""
import ctypes as C
import json
import sys
from ctypes import wintypes as W

MIB = 1048576


class GUID(C.Structure):
    _fields_ = [("a", C.c_uint32), ("b", C.c_uint16), ("c", C.c_uint16), ("d", C.c_ubyte * 8)]


class Desc(C.Structure):
    _fields_ = [("name", W.WCHAR * 128), ("vendor", C.c_uint), ("device", C.c_uint), ("sub", C.c_uint), ("rev", C.c_uint),
                ("dedicated", C.c_size_t), ("system", C.c_size_t), ("shared", C.c_size_t), ("low", C.c_uint32), ("high", C.c_int32), ("flags", C.c_uint)]


class Value(C.Structure):
    _fields_ = [("status", C.c_uint32), ("large", C.c_longlong)]


class Item(C.Structure):
    _fields_ = [("name", W.LPWSTR), ("value", Value)]


def method(pointer, index, *types):
    table = C.cast(pointer, C.POINTER(C.POINTER(C.c_void_p))).contents
    return C.WINFUNCTYPE(C.c_long, C.c_void_p, *types)(table[index])


def cards():
    factory = C.c_void_p()
    iid = GUID(0x770AAE78, 0xF26F, 0x4DBA, (C.c_ubyte * 8)(0xA8, 0x29, 0x25, 0x3C, 0x83, 0xD1, 0xB3, 0x87))
    if C.WinDLL("dxgi").CreateDXGIFactory1(C.byref(iid), C.byref(factory)) != 0:
        return []
    found = []
    for i in range(16):
        adapter = C.c_void_p()
        if method(factory, 12, C.c_uint, C.POINTER(C.c_void_p))(factory, i, C.byref(adapter)) != 0:
            break
        desc = Desc()
        if method(adapter, 10, C.POINTER(Desc))(adapter, C.byref(desc)) == 0 and not desc.flags & 2:
            found.append({"name": desc.name, "vendor": desc.vendor, "dedicated": desc.dedicated // MIB, "shared": desc.shared // MIB,
                          "luid": f"luid_0x{desc.high & 0xFFFFFFFF:08x}_0x{desc.low:08x}"})
        method(adapter, 2)(adapter)
    method(factory, 2)(factory)
    return found


def usage(counter):
    pdh = C.WinDLL("pdh")
    query, handle = C.c_void_p(), C.c_void_p()
    if pdh.PdhOpenQueryW(None, 0, C.byref(query)) != 0:
        return None
    try:
        if pdh.PdhAddEnglishCounterW(query, "\\GPU Adapter Memory(*)\\" + counter, 0, C.byref(handle)) != 0 or pdh.PdhCollectQueryData(query) != 0:
            return None
        size, count = C.c_uint32(0), C.c_uint32(0)
        pdh.PdhGetFormattedCounterArrayW(handle, 0x400, C.byref(size), C.byref(count), None)
        if not size.value:
            return None
        data = C.create_string_buffer(size.value)
        if pdh.PdhGetFormattedCounterArrayW(handle, 0x400, C.byref(size), C.byref(count), data) != 0:
            return None
        used = {}
        for item in C.cast(data, C.POINTER(Item * count.value)).contents:
            key = item.name.lower().split("_phys")[0]
            used[key] = used.get(key, 0) + item.value.large // MIB
        return used
    finally:
        pdh.PdhCloseQuery(query)


def main():
    out = cards()
    dedicated, shared = usage("Dedicated Usage"), usage("Shared Usage")
    for c in out:
        luid = c.pop("luid")
        c["used"] = None if dedicated is None else dedicated.get(luid)
        c["sharedUsed"] = None if shared is None else shared.get(luid)
    json.dump(out, sys.stdout)


try:
    main()
except Exception as e:
    print(json.dumps([]))
    print(e, file=sys.stderr)
