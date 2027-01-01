#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# The UFW container and cipher are adapted from SLOOP 2.8's fm1pkg_make.py.
# Copyright (C) 2026 Leo Kuroshita (@kurogedelic), Hügelton Instruments
"""Wrap SLOOP 3's application area in a .fwsc package for fm1-emu."""

import argparse
import struct
from pathlib import Path

from mkfw import AREA_END, crc16, record

APP_OFFSET = 0x4000
APP_ENTRY = 0x120
KEY_OFFSET = 0x80
EMULATOR_KEY = 0x980F
FLASH_HEADER = bytes.fromhex("20022f104cc900f00f001010a4ff4e5d0b41e0cd781dc856417fb367cf9f")
PRODUCT = b"FM-1_EMU_MUTE"


def mask(data, offset, length, key=0xFFFF):
    for i in range(offset, offset + length):
        data[i] ^= key & 0xFF
        key = ((key << 1) ^ (0x1021 if key & 0x8000 else 0)) & 0xFFFF


def flash_image(area):
    if not APP_ENTRY < len(area) <= AREA_END:
        raise ValueError("expected a SLOOP 3 application area (fw.area)")
    app = area[APP_ENTRY:]
    app_crc = crc16(app)
    expected = (
        record(app_crc, 0x02000000 + APP_ENTRY, len(area), 0x83, "app_area_head")
        + record(app_crc, APP_ENTRY, len(app), 0x82, "app.bin", 1)
    )
    if not area.startswith(expected):
        raise ValueError("invalid application records or checksum in fw.area")

    # A synthetic key record and directory let fm1-emu locate and decode the application.
    key_data = bytes([0x10] * 16 + [0x10 if EMULATOR_KEY & (1 << bit) else 0xEF for bit in range(16)])
    key_record = key_data + struct.pack("<H", crc16(key_data))
    directory = bytearray(struct.pack("<H", crc16(FLASH_HEADER)) + FLASH_HEADER)
    directory.extend(record(crc16(key_record), KEY_OFFSET, len(key_record), 0x02, "isd_config.ini"))
    directory.extend(record(0xFFFF, APP_OFFSET, len(area), 0x81, "app_dir_head", 0xFFFF))
    for offset in range(0, len(directory), 32):
        mask(directory, offset, 32)

    flash = bytearray(b"\xff" * APP_OFFSET) + area
    flash[:len(directory)] = directory
    flash[KEY_OFFSET:KEY_OFFSET + len(key_record)] = key_record
    for offset in range(0, len(area), 32):
        mask(flash, APP_OFFSET + offset, min(32, len(area) - offset), EMULATOR_KEY ^ (offset >> 2))
    return flash


def fwsc_package(flash):
    # The only payload is the flash image. The emulator boots the app directly.
    data_offset = 0x400
    header = bytearray(0x40)
    struct.pack_into("<IHHHH", header, 4, data_offset + len(flash), 1, 4, 0x0200, 0)
    header[16:22] = b"AC791N"
    entry = bytearray(0x50)
    struct.pack_into("<HHHHIII", entry, 0, 0, 0, crc16(flash), 0, data_offset, len(flash), (len(flash) + 31) & ~31)
    entry[0x40:0x49] = b"flash.bin"
    mask(entry, 0, len(entry))
    struct.pack_into("<H", header, 2, crc16(entry))
    struct.pack_into("<H", header, 0, crc16(header[2:]))
    mask(header, 0, len(header))

    logical_header = (header + entry).ljust(data_offset, b"\xff")
    package = bytearray()
    for block in range(20):
        offset = block * 0x2F
        package.extend(logical_header[offset:offset + 0x2F])
        package.append(PRODUCT[block] + block + 1 if block < len(PRODUCT) else 0x7D)
    package.extend(logical_header[20 * 0x2F:])
    package.extend(flash)
    return package


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("area", nargs="?", type=Path, default=Path("build/fw/fw.area"),
                        help="input image (default: %(default)s)")
    parser.add_argument("output", nargs="?", type=Path, default=Path("build/emu/sloop3-emu-only.fwsc"),
                        help="output package (default: %(default)s)")
    args = parser.parse_args()
    try:
        if args.area.resolve() == args.output.resolve():
            raise ValueError("use a different path for the output package")
        package = fwsc_package(flash_image(args.area.read_bytes()))
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_bytes(package)
    except (OSError, ValueError) as error:
        parser.exit(1, f"{parser.prog}: {error}\n")
    print(f"{args.output}: {len(package)} bytes (fm1-emu only)")


if __name__ == "__main__":
    main()
