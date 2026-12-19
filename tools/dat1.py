"""
Fallout 1 .DAT (DAT1) reader, for DH1 (wiki/dh1_plan.md, wiki/fallout1.md "DAT1").

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.

CE refs (fallout1-ce):
- plib/db/db.cc db_init_database / db_assoc_load_dir_entry, plib/assoc/assoc.cc assoc_load:
  big-endian; a directory table at the start (count, 3 more u32, then each name as a 1-byte
  length and text; the root is "."), then per directory a 16-byte header whose first u32 is
  the file count, and per file its name (1-byte length) and flags, offset, length, packed length.
- plib/db/db.cc db_read_to_buf: flags & 0xF0 -- 0x20 stored, 0x40 chunks (a big-endian u16
  header each; bit 0x8000 = the next n & 0x7FFF bytes are raw, else n bytes of LZSS),
  0x10 (or flags 0) one LZSS stream of `packed length` bytes.
- plib/db/lzss.cc lzss_decode_to_buf: a 4 KiB ring of spaces from index 4078; a flag bit 1
  is a literal, 0 a reference (offset lo | (hi & 0xF0) << 4, length (hi & 0x0F) + 3).

The API follows tools/dat2.py: readDAT(f) -> {path: File}, readFile(f, entry), dumpFiles(f, outDir).
Paths are lower-case with '/' (the engine upper-cases names before looking them up,
db_read_to_buf -> compat_strupr, so case carries no meaning).
"""

import collections, os, struct, sys
import progress

File = collections.namedtuple("File", "filename flags offset unpackedSize packedSize")

def isDAT1(f):
	"""A DAT1 starts with a small big-endian directory count; a DAT2's first bytes are file
	data and its tree is at the end (dat2.readDAT)."""
	f.seek(0)
	head = f.read(16)
	if len(head) < 16:
		return False
	count, _max, _size, _junk = struct.unpack(">4I", head)
	return 0 < count < 4096 and _max >= count

def readDAT(f):
	f.seek(0)
	data = f.read()
	pos = 0

	def u32():
		nonlocal pos
		v = struct.unpack_from(">I", data, pos)[0]
		pos += 4
		return v

	def name():
		nonlocal pos
		n = data[pos]
		s = data[pos + 1:pos + 1 + n].decode("latin-1")
		pos += 1 + n
		return s

	dirCount = u32()
	pos += 12  # max, datasize, junk (assoc_load)
	dirs = [name() for _ in range(dirCount)]
	tree = collections.OrderedDict()
	for d in dirs:
		fileCount = u32()
		pos += 12
		prefix = "" if d == "." else d.replace("\\", "/").lower() + "/"
		for _ in range(fileCount):
			fn = prefix + name().lower()
			flags, offset, length, packed = u32(), u32(), u32(), u32()
			tree[fn] = File(fn, flags, offset, length, packed)
	return tree

def lzssDecode(buf, out):
	"""plib/db/lzss.cc lzss_decode_to_buf: decode all of buf, append to the bytearray out."""
	ring = bytearray(b" " * 4096)
	ri = 4078
	pos, end = 0, len(buf)
	while pos < end:
		flags = buf[pos]
		pos += 1
		for bit in range(8):
			if pos >= end:
				break
			if flags & (1 << bit):
				c = buf[pos]
				pos += 1
				out.append(c)
				ring[ri] = c
				ri = (ri + 1) & 0xFFF
			else:
				if pos + 1 >= end:
					return out
				lo, hi = buf[pos], buf[pos + 1]
				pos += 2
				off = lo | ((hi & 0xF0) << 4)
				for i in range((hi & 0x0F) + 3):
					c = ring[(off + i) & 0xFFF]
					out.append(c)
					ring[ri] = c
					ri = (ri + 1) & 0xFFF
	return out

def decode(data, entry):
	"""One file's bytes out of the whole archive (db.cc db_read_to_buf)."""
	kind = (entry.flags & 0xF0) or 0x10
	off = entry.offset
	if kind == 0x20:
		out = bytes(data[off:off + entry.unpackedSize])
	elif kind == 0x10:
		out = bytes(lzssDecode(data[off:off + entry.packedSize], bytearray()))
	elif kind == 0x40:
		buf = bytearray()
		while len(buf) < entry.unpackedSize:
			h = struct.unpack_from(">H", data, off)[0]
			off += 2
			if h & 0x8000:
				n = h & 0x7FFF
				buf += data[off:off + n]
			else:
				n = h
				lzssDecode(data[off:off + n], buf)
			off += n
		out = bytes(buf)
	else:
		raise ValueError("%s: unknown DAT1 flags 0x%x" % (entry.filename, entry.flags))
	if len(out) != entry.unpackedSize:
		raise ValueError("%s: unpacked %d bytes, the directory says %d" % (entry.filename, len(out), entry.unpackedSize))
	return out

def readFile(f, entry):
	f.seek(entry.offset)
	kind = (entry.flags & 0xF0) or 0x10
	# packedSize counts a 0x40 file's chunk headers too (checked on MASTER.DAT)
	data = f.read(entry.unpackedSize if kind == 0x20 else entry.packedSize)
	return decode(data, entry._replace(offset=0))

# A worker per CPU: LZSS in Python is slow, and every file decodes on its own.
_archive = None

def _initWorker(path):
	global _archive
	with open(path, "rb") as fh:
		_archive = fh.read()

def _dumpOne(job):
	entry, outPath = job
	try:
		data = decode(_archive, entry)
	except Exception as e:
		return "%s: %s" % (entry.filename, e)
	os.makedirs(os.path.dirname(outPath), exist_ok=True)
	with open(outPath, "wb") as fp:
		fp.write(data)
	return None

def dumpFiles(path, outDir, label=None, workers=None):
	"""Extract every file of the DAT1 at `path` into outDir (lower-case paths); returns the
	paths written. Errors are printed per file, as tools/dat2.py dumpFiles does."""
	import multiprocessing
	with open(path, "rb") as f:
		tree = readDAT(f)
	jobs = [(e, os.path.join(outDir, *name.split("/"))) for name, e in tree.items()]
	label = label or os.path.basename(path)
	written = []
	with multiprocessing.Pool(workers, initializer=_initWorker, initargs=(path,)) as pool:
		for i, err in enumerate(pool.imap(_dumpOne, jobs, chunksize=16)):
			progress.step(i, len(jobs), label + ": " + jobs[i][0].filename)
			if err:
				print("ERROR:", err)
			else:
				written.append(jobs[i][0].filename)
	return written

def main():
	if len(sys.argv) < 3:
		print("USAGE:", sys.argv[0], "DAT_FILE OUT_DIR")
		return
	n = len(dumpFiles(sys.argv[1], sys.argv[2]))
	print("extracted %d files" % n)

if __name__ == "__main__":
	main()
