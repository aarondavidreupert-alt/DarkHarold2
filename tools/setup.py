"""
Copyright 2015-2017 darkf

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
"""

# Setup script to import Fallout 2 data for DarkFO

from __future__ import print_function
import sys, os, glob, json, re, shutil, traceback, io, contextlib

def error(msg):
	print("ERROR:", msg)
	sys.exit(1)

def warn(msg):
	print("WARNING:", msg)

def info(msg):
	print(msg)

# Check for numpy and pillow (required)
info("Checking for necessary Python modules...")

try: import numpy
except ImportError:
	error("NumPy not found. Please install it from http://www.numpy.org or http://www.lfd.uci.edu/~gohlke/pythonlibs/#numpy . Make sure the version matches your installed version of Python (%d.%d)." % (sys.version_info.major, sys.version_info.minor))

try: from PIL import Image
except ImportError:
	error("Pillow not found. Please see https://pillow.readthedocs.io/en/4.0.x for installation instructions. Make sure the version matches your installed version of Python (%d.%d)." % (sys.version_info.major, sys.version_info.minor))

# import local modules — all siblings of this file under tools/, so no
# sys.path manipulation needed: Python adds the running script's own
# directory to sys.path[0] automatically. Run as `python tools/setup.py ...`
# from the project root so the *output* paths below (data/, art/, proto/,
# maps/, lut/) still land in the project root regardless of where this
# script file lives.
import dat2
import dat1
import parseCritTable
import exportImagesPar
import export_mask_frms
import exportFonts
import exportPRO
import fomap
import convertLST
import convertEndgame
import convertAudio
import convertMovies
import convertSpeech
import parse_gam
import int2lua
import stitchWorldmap
import makeCutouts
import fallout2Cfg
import progress

# global paths/flags
SRC_DIR = None
# The game the install holds: "dh2" (Fallout 2, the default) or "dh1" (Fallout 1, --game dh1,
# wiki/dh1_plan.md). DH1 writes everything under games/dh1/ (GAME_ROOTS), the same layout
# as DH2's data/, art/, proto/, maps/, lut/ and audio/ in the project root.
GAME = "dh2"
GAME_ROOTS = {"dh2": ".", "dh1": os.path.join("games", "dh1"), "dh1demo": os.path.join("games", "dh1demo")}
REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# The DH1 demo (--game dh1demo, wiki/dh1_plan.md "DH1 demo"): the 1997 Fallout demo's own files
# (Falldemo.dat: Scrapheap's scripts and dialogue, the demo's premade characters), laid over DH1's
# converted data like a mod folder (games/dh1demo/manifest.json, src/gameProfile.ts OVERLAY_ROOTS).
# Only the kinds below are taken, and only a file the full game lacks or has in another version:
# the art, protos and the rest are the full game's. The demo's junkdemo.map is map version 16,
# which neither CE nor fomap.py reads; the full game's master.dat has the same map as version 19
# (the same spatials and objects), which DH1 already converted.
DEMO_DAT = "Falldemo.dat"
DEMO_KINDS = (  # (the folder in Falldemo.dat, its place in DH1's data/)
	("scripts", "scripts"),
	("text/dialog", "text/english/dialog"),
	("premade", "premade"),
)

def build_dh1demo():
	"""--game dh1demo: SRC_DIR holds Falldemo.dat (the demo's folder); DH1 must be built first."""
	dh1 = os.path.join(REPO_ROOT, GAME_ROOTS["dh1"])
	dat = next((os.path.join(SRC_DIR, f) for f in os.listdir(SRC_DIR) if f.lower() == DEMO_DAT.lower()), None)
	if dat is None:
		error("%s holds no %s (the 1997 Fallout demo's folder)." % (SRC_DIR, DEMO_DAT))
	if not os.path.isdir(os.path.join(dh1, "data", "scripts")) or not os.path.exists(os.path.join(dh1, "maps", "junkdemo.json")):
		error("Build DH1 first (setup.py <Fallout 1 install> --game dh1): the demo is laid over its data.")
	import shutil, tempfile
	tmp = tempfile.mkdtemp(prefix="dh1demo_")
	try:
		info("Extracting %s..." % DEMO_DAT)
		info("  %d files" % len(dat1.dumpFiles(dat, tmp)))
		def find_dir(rel):  # DAT1 keeps the names' case as the archive spells them
			d = tmp
			for part in rel.split("/"):
				hit = next((e for e in os.listdir(d) if e.lower() == part), None) if os.path.isdir(d) else None
				if hit is None:
					return None
				d = os.path.join(d, hit)
			return d
		if os.path.isdir("data"):
			shutil.rmtree("data")
		files = []
		for src_rel, dst_rel in DEMO_KINDS:
			src = find_dir(src_rel)
			if src is None:
				warn("  %s has no %s/" % (DEMO_DAT, src_rel))
				continue
			taken = 0
			for name in sorted(os.listdir(src)):
				lower = name.lower()
				if src_rel == "scripts" and lower == "scripts.lst":
					continue  # the map's script indices are the full game's list (the junkdemo map is its copy)
				with open(os.path.join(src, name), "rb") as fh:
					data = fh.read()
				full = os.path.join(dh1, "data", *dst_rel.split("/"), lower)
				if os.path.exists(full):
					with open(full, "rb") as fh:
						if fh.read() == data:
							continue  # DH1 has the same file
				out = os.path.join("data", *dst_rel.split("/"), lower)
				os.makedirs(os.path.dirname(out), exist_ok=True)
				with open(out, "wb") as fh:
					fh.write(data)
				files.append("data/%s/%s" % (dst_rel, lower))
				taken += 1
			info("  %s: %d files of the demo's own" % (dst_rel, taken))
	finally:
		shutil.rmtree(tmp, ignore_errors=True)
	# the demo's scripts to Lua, as decompile_scripts does for DH1
	import int2lua
	done = failed = 0
	for rel in [f for f in files if f.endswith(".int")]:
		try:
			# the variable names and message texts: the demo's own files first, then DH1's
			text = int2lua.decompile_file(rel, [], base=[os.path.join(dh1, "data")], game="dh1demo")
		except Exception as e:
			failed += 1
			info("  %s stays bytecode: %s" % (os.path.basename(rel), e))
			continue
		lua = rel[:-4] + ".lua"
		with open(lua, "w", encoding="utf-8", newline="\n") as fh:
			fh.write(text)
		files.append(lua)
		done += 1
	info("Decompiled %d demo scripts to Lua (%d left as .int)" % (done, failed))
	with open("manifest.json", "w", encoding="utf-8", newline="\n") as fh:
		json.dump({"name": "dh1demo", "source": DEMO_DAT, "files": sorted(files)}, fh, indent=1)
	info("Wrote manifest.json: %d files over DH1's data; play at play.html#game=dh1demo" % len(files))
	return True

def dh1_skips(stage, why):
	"""A stage DH1 does not run (yet): said once, never silently."""
	if GAME == "dh1":
		info("Skipping %s for DH1: %s" % (stage, why))
		return True
	return False
NO_EXTRACT_DAT = False
NO_MODS = False  # --no-mods: build no mod folders (build_mods), the vanilla game only

# Mod archives the pipeline never reads, though an install may have them: sfall's own
# resources (sfall.dat: its item-highlighting and NPC-control scripts and replacement
# interface art, sfall engine features) and the hi-res patch (f2_res.dat: high-resolution
# interface art and .edg scroll edges, which DarkHarold2's own resolution scaling and zoom
# replace; CE reads neither). See wiki/upu_support.md.
SKIPPED_MOD_ARCHIVES = {
	"sfall.dat": "sfall engine resources (highlighting / party control scripts, interface art)",
	"f2_res.dat": "hi-res patch art and map edges (DarkHarold2 scales the view itself)",
}
NO_EXPORT_IMAGES = False
EXE_PATH = None

def setup_check():
	global EXE_PATH

	# Check whether everything we need to set up is included in the given source directory

	print("Checking installation directory (%s)..." % SRC_DIR)

	def install_file_exists(path):
		return os.path.exists(os.path.join(SRC_DIR, path))

	if not os.path.exists(SRC_DIR):
		error("Installation directory (%s) does not exist." % SRC_DIR)
	if not (install_file_exists("master.dat") and install_file_exists("critter.dat")):
		error("Installation directory does not contain master.dat or critter.dat, please ensure they exist.")
	with open(os.path.join(SRC_DIR, "master.dat"), "rb") as f:
		is_f1 = dat1.isDAT1(f)
	if GAME == "dh1" and not is_f1:
		error("--game dh1 needs a Fallout 1 install, but %s holds a Fallout 2 master.dat." % SRC_DIR)
	if GAME == "dh2" and is_f1:
		error("%s holds a Fallout 1 master.dat: run with --game dh1 (DH1, wiki/dh1_plan.md)." % SRC_DIR)
	if GAME == "dh1":
		# Fallout 1's exe holds no table the pipeline reads (CE's are compiled into DH1)
		return True
	if not install_file_exists("fallout2.exe"):
		warn("Installation directory does not contain fallout2.exe. Please ensure this is the right directory and the file exists. Some features may not be available without it!")
	else:
		EXE_PATH = os.path.join(SRC_DIR, "fallout2.exe")
		check_game_version(EXE_PATH)

	return True

# fallout2.exe builds DarkHarold2 is tested with: Fallout 2 1.02 US (the Steam release; CE
# and sfall need that version too). CRC32 of the whole file.
TESTED_EXE_CRC32 = {
	0xD1A5F960: "Fallout 2 1.02 US (Steam)",
	0xEC8A43A1: "Fallout 2 1.02 US (Steam, hi-res patched copy)",
}

def check_game_version(exe_path):
	"""Warn (do not stop) when fallout2.exe is not a build the pipeline was tested with."""
	import zlib
	try:
		with open(exe_path, "rb") as f:
			crc = zlib.crc32(f.read()) & 0xFFFFFFFF
	except OSError as e:
		warn("Could not read %s to check the game version: %s" % (exe_path, e))
		return False
	if crc in TESTED_EXE_CRC32:
		info("Game version: %s" % TESTED_EXE_CRC32[crc])
		return True
	warn("fallout2.exe (CRC32 %08X) is not a version DarkHarold2 was tested with. Only Fallout 2 1.02 US "
	     "is tested (the version CE and sfall need); another version or language may convert "
	     "with missing or wrong data. Continuing." % crc)
	return False

def parse_crit_table(overwrite=True):
	if dh1_skips("crit_table", "DH1 uses fallout1-ce's compiled-in tables"):
		return True
	outFile = "lut/criticalTables.json"
	if not overwrite and os.path.exists(outFile):
		info(f"Skipping critical table parse - {outFile} already exists")
		return True

	if EXE_PATH is not None:
		info("Parsing critical table from fallout2.exe...")
		try:
			with open(EXE_PATH, "rb") as fp:
				# TODO: Don't hardcode paths, and need version check!
				critTables = parseCritTable.readCriticalTables(fp, 0x000fef78, 0x00106597)
				json.dump(critTables, open(outFile, "w"))
				info("Done parsing critical table")
		except Exception:
			traceback.print_exc()
			warn("Error occurred while parsing critical table (see traceback above).")
	else:
		warn("Cannot parse critical table, missing fallout2.exe")

	return True

def install_music_dirs():
	"""The install's music folders: CE gameSoundInit reads [sound] music_path1 / music_path2
	from fallout2.cfg (default sound/music, outside data/ and the DATs); Fallout 1 from
	fallout.cfg (fallout1-ce gsound.cc gsound_init; Steam: data\\sound\\music)."""
	paths = []
	cfg = os.path.join(SRC_DIR, "fallout.cfg" if GAME == "dh1" else "fallout2.cfg")
	if os.path.isfile(cfg):
		section = None
		with open(cfg, encoding="latin-1") as f:
			for line in f:
				line = line.strip()
				if line.startswith("[") and line.endswith("]"):
					section = line[1:-1].lower()
				elif section == "sound" and "=" in line:
					key, value = line.split("=", 1)
					if key.strip().lower() in ("music_path1", "music_path2") and value.strip():
						paths.append(value.strip())
	paths += [os.path.join("sound", "music"), os.path.join("data", "sound", "music")]
	found = []
	for p in paths:
		p = p.replace("\\", os.sep).rstrip(os.sep)
		full = p if os.path.isabs(p) else os.path.join(SRC_DIR, p)
		if os.path.isdir(full) and os.path.normcase(os.path.abspath(full)) not in [os.path.normcase(os.path.abspath(x)) for x in found]:
			found.append(full)
	return found

def copy_music():
	"""Copy the install's music (*.acm) to data/sound/music for export_audio."""
	out = os.path.join("data", "sound", "music")
	copied = 0
	for src in install_music_dirs():
		for name in os.listdir(src):
			if not name.lower().endswith(".acm"):
				continue
			dest = os.path.join(out, name.lower())
			path = os.path.join(src, name)
			if os.path.exists(dest) and os.path.getsize(dest) == os.path.getsize(path):
				continue
			os.makedirs(out, exist_ok=True)
			shutil.copyfile(path, dest)
			copied += 1
	if copied:
		info("Copied %d music file(s) to %s" % (copied, out))
	elif not (os.path.isdir(out) and os.listdir(out)):
		warn("No music found in the install (fallout2.cfg [sound] music_path1, sound/music) - the game will have no music.")
	return True

def extract_dats(overwrite=True):
	if not overwrite and os.path.exists("data") and os.path.exists(os.path.join("data", "color.pal")):
		info("Skipping DAT extraction - data/ already populated")
		copy_music()  # not in the DATs: an older pipeline never copied it
		return True

	# Create data directory
	if not os.path.exists("data"):
		os.mkdir("data")

	def extract_dat(path):
		with open(path, "rb") as f:
			dat2.dumpFiles(f, "data")

	if not NO_EXTRACT_DAT and GAME == "dh1":
		# DAT1 (tools/dat1.py). Only the DATs: Fallout 1 also loads loose files from data\\
		# first (fallout.cfg master_patches), but an install's loose folder may be a broken
		# extraction (wiki/fallout1.md "The install"); copy_music below takes the music
		# from it, which is not in the DATs.
		for dat in ("critter.dat", "master.dat"):
			info("Extracting %s..." % dat)
			n = len(dat1.dumpFiles(os.path.join(SRC_DIR, dat), "data"))
			info("  %d files" % n)
		info("Done extracting DAT archives.")
	elif not NO_EXTRACT_DAT:
		# Extract DATs
		info("Extracting master.dat...")
		extract_dat(os.path.join(SRC_DIR, "master.dat"))

		info("Extracting critter.dat...")
		extract_dat(os.path.join(SRC_DIR, "critter.dat"))

		# Black Isle's patches, which CE loads over them (game.cc gameInit,
		# "patch%03d.dat"); sfall's mods/ become mod folders (build_mods)
		for i in range(100):
			p = os.path.join(SRC_DIR, "patch%03d.dat" % i)
			if os.path.isfile(p):
				info("Extracting patch%03d.dat..." % i)
				overlay_dat(p, "data")
		# sfall's own settings file, read by get_ini_setting("ddraw.ini|...")
		if not NO_MODS and os.path.isfile(os.path.join(SRC_DIR, "ddraw.ini")):
			shutil.copyfile(os.path.join(SRC_DIR, "ddraw.ini"), os.path.join("data", "ddraw.ini"))
		stale = os.path.join("data", "mod_sources.json")  # written by an older pipeline
		if os.path.exists(stale):
			os.remove(stale)

		info("Done extracting DAT archives.")

	# the music is not in the DATs: the install keeps it in sound\music (fallout2.cfg)
	copy_music()

	return True

def install_mods():
	"""[(name, label, "dat" | "dir", path)] the install's sfall mods in load order, lowest
	priority first: mods/mods_order.txt top to bottom, a later line winning, a name listed
	twice counting at its last line (sfall LoadOrder.cpp; ddraw.ini: master_patches >
	critter_patches > mods_order.txt > PatchFileXX > patchXXX.dat > sfall.dat >
	critter.dat > f2_res > master.dat). SKIPPED_MOD_ARCHIVES are left out. `name` is the
	mod folder build_mods writes: the archive's or folder's name without extension."""
	order = os.path.join(SRC_DIR, "mods", "mods_order.txt")
	if NO_MODS or not os.path.isfile(order):
		return []
	seen = []
	with open(order, encoding="latin-1") as fh:
		for line in fh:
			entry = re.split(r"[;#]", line, 1)[0].strip()
			if entry:
				seen.append(entry)
	entries = [e for i, e in enumerate(seen) if e not in seen[i + 1:]]
	out = []
	for entry in entries:
		base = os.path.basename(entry.replace("\\", "/")).lower()
		if base in SKIPPED_MOD_ARCHIVES:
			info("Skipping mods/%s: %s" % (entry, SKIPPED_MOD_ARCHIVES[base]))
			continue
		name = re.sub(r"[^a-z0-9_.-]", "_", os.path.splitext(base)[0])
		p = os.path.join(SRC_DIR, "mods", entry)
		if os.path.isfile(p) and base.endswith(".dat"):
			out.append((name, "mods/" + entry, "dat", p))
		elif os.path.isdir(p):
			out.append((name, "mods/" + entry, "dir", p))
		else:
			info("mods_order.txt: mods/%s not found, skipped" % entry)
	return out

def overlay_dat(path, dest):
	"""Extract one .dat into dest/ (paths lower-cased); returns the paths it wrote."""
	names = []
	with open(path, "rb") as f:
		tree = dat2.readDAT(f, posixPaths=True)
		for i, (name, entry) in enumerate(tree.items()):
			progress.step(i, len(tree), os.path.basename(path) + ": " + name)
			name = name.lower()
			out = os.path.join(dest, name)
			os.makedirs(os.path.dirname(out), exist_ok=True)
			with open(out, "wb") as fp:
				fp.write(dat2.readFile(f, entry))
			names.append(name)
	return names

def overlay_dir(path, dest):
	"""Copy one mod folder into dest/ (paths lower-cased, as in the .dat files)."""
	names = []
	for root, _dirs, files in os.walk(path):
		for n in files:
			rel = os.path.relpath(os.path.join(root, n), path).replace("\\", "/").lower()
			out = os.path.join(dest, rel)
			os.makedirs(os.path.dirname(out), exist_ok=True)
			shutil.copyfile(os.path.join(root, n), out)
			names.append(rel)
	return names

# Files a mod folder merges into the vanilla one instead of replacing it (they index
# every image / proto; src/modAssets.ts MERGED_FILES)
MOD_MERGED_FILES = ["art/imageMap.json", "proto/pro.json"]

def build_mods(overwrite=True):
	"""Each install mod (install_mods: the Unofficial Patch's mods/upu.dat, ...) becomes a
	folder mods/<name>/ that mirrors the project layout, converted with the same
	converters as the vanilla data, plus mods/<name>/manifest.json listing its files.
	The engine loads a mod's file instead of the vanilla one while the mod is listed in
	the project's mods/mods_order.txt (src/modAssets.ts) — the vanilla files are never
	changed. Lookups a converter needs from files the mod does not have (a map's protos
	and .lst files, a script's message texts) fall back to the mods below it, then the
	vanilla data/. A DH2 addition after sfall's mods/ load order; wiki/upu_support.md."""
	mods = install_mods()
	if not mods:
		info("No install mods to build (mods/mods_order.txt)" + (" - --no-mods" if NO_MODS else ""))
		return True
	lower = [os.path.join("data")]  # data dirs under the mod being built, best first
	for name, label, kind, path in mods:
		out = os.path.join("mods", name)
		manifest = os.path.join(out, "manifest.json")
		if os.path.isdir(out) and not os.path.exists(manifest):
			warn("mods/%s exists and is not a pipeline-built mod (no manifest.json) - not touching it" % name)
			continue
		if not overwrite and os.path.exists(manifest):
			info("Skipping mod %s - %s already exists" % (name, manifest))
			lower.insert(0, os.path.join(out, "data"))
			continue
		if os.path.isdir(out):
			shutil.rmtree(out)
		info("Building mod folder mods/%s from %s..." % (name, label))
		progress.busy("mods/%s: extracting %s" % (name, label))
		data = os.path.join(out, "data")
		raw = overlay_dat(path, data) if kind == "dat" else overlay_dir(path, data)
		# its settings: mods/<name>.ini next to the archive (get_ini_setting("mods\\upu.ini|..."))
		ini = os.path.join(SRC_DIR, "mods", name + ".ini")
		if os.path.isfile(ini):
			os.makedirs(os.path.join(data, "mods"), exist_ok=True)
			shutil.copyfile(ini, os.path.join(data, "mods", name + ".ini"))
		build_mod_assets(out, data, lower, raw)
		# the raw files the conversion replaced, which the engine never reads (as
		# --delete-originals for the vanilla data; rebuilt from the archive on the next
		# run). .pro / .lst / .gam stay: a later mod's build looks them up.
		for r in raw:
			if re.search(r"\.(frm|fr[0-5]|map|acm|pal)$", r):
				try:
					os.remove(os.path.join(data, r))
				except OSError:
					pass
		for root, _dirs, _fs in os.walk(out, topdown=False):  # converters' empty output folders
			if root != out and not os.listdir(root):
				os.rmdir(root)
		files, merge = [], []
		for root, _dirs, fs in os.walk(out):
			for n in fs:
				rel = os.path.relpath(os.path.join(root, n), out).replace("\\", "/")
				if rel == "manifest.json":
					continue
				(merge if rel in MOD_MERGED_FILES else files).append(rel)
		with open(manifest, "w", encoding="utf-8") as fh:
			json.dump({"name": name, "source": label, "generated": "tools/setup.py build_mods",
				"files": sorted(files), "merge": sorted(merge)}, fh, indent=0)
		info("mods/%s: %d files (%s)" % (name, len(files) + len(merge), manifest))
		add_to_mods_order(name)
		lower.insert(0, data)
	return True

def build_mod_assets(out, data, lower, raw):
	"""Convert one mod's raw files (data = mods/<name>/data, `raw` the paths extracted
	there) into mods/<name>/: the converters of the vanilla stages, run on the mod's
	files only. `lower` lists the data dirs under it, best first."""
	layers = [data] + lower
	has = lambda prefix: any(r.startswith(prefix) for r in raw)
	# images (the mod's own art; art/imageMap.json lists only them - merged at run time)
	if any(r.startswith("art/") and re.search(r"\.fr[m0-5]$", r) for r in raw):
		pal = next((p for p in (os.path.join(d, "color.pal") for d in layers) if os.path.exists(p)), None)
		if pal is None:
			warn("No color.pal - mod art not converted")
		else:
			info("  converting images...")
			try:
				exportImagesPar.convertAll(exportImagesPar.readPAL(pal), data, os.path.join(out, "art"))
			except Exception:
				traceback.print_exc()
				warn("Error converting the mod's images (see traceback above).")
	if any(re.match(r"font\d+\.(aaf|fon)$", r) for r in raw):
		exportFonts.convert_all(data, os.path.join(out, "art", "fonts"), verbose=False)
	# protos (proto/pro.json with the mod's protos only - merged at run time)
	if has("proto/") and any(r.endswith(".pro") for r in raw):
		info("  converting protos...")
		exportPRO.extractPROs(os.path.join(data, "proto"), os.path.join(out, "proto"))
		for sub in os.listdir(os.path.join(out, "proto")):  # extractPROs' empty per-type folders
			d = os.path.join(out, "proto", sub)
			if os.path.isdir(d) and not os.listdir(d):
				os.rmdir(d)
	# .lst files: each the whole list (a mod ships the full list with its additions)
	if any(r.endswith(".lst") for r in raw):
		convertLST.convert_lsts(data, os.path.join(out, "lut", "lst"))
	# global and map variables
	if any(r.endswith(".gam") for r in raw):
		parse_gam.convert_gam(data, data, empty_for_maps_without_gam=False)
	# maps: the mod's own, and every vanilla map whose conversion the mod's .lst / proto
	# files change (fomap takes art names and object subtypes from them)
	maps_out = os.path.join(out, "maps")
	mod_maps = [r for r in raw if r.startswith("maps/") and r.endswith(".map")]
	lookups_changed = any(r.endswith(".lst") or r.endswith(".pro") for r in raw)
	if mod_maps or lookups_changed:
		info("  converting maps...")
		os.makedirs(maps_out, exist_ok=True)
	for r in mod_maps:
		mapName = os.path.splitext(os.path.basename(r))[0]
		try:
			fomap.exportMap(layers, os.path.join(data, r), os.path.join(maps_out, mapName + ".json"))
		except Exception:
			traceback.print_exc()
			warn("Error converting the mod's map %s (see traceback above)." % r)
		mvars = os.path.join(data, "maps", mapName + ".mvars.json")
		if not os.path.exists(mvars) and not any(os.path.exists(os.path.join(d, "maps", mapName + ".mvars.json")) for d in lower):
			with open(mvars, "w") as fh:  # a new map without a .gam (CE: no map vars)
				json.dump({}, fh)
	if lookups_changed:
		mod_names = {os.path.splitext(os.path.basename(r))[0] for r in mod_maps}
		vanilla = sorted(glob.glob(os.path.join("data", "maps", "*.map")))
		if not vanilla:
			warn("No data/maps/*.map (deleted originals?) - the vanilla maps are not checked against the mod's .lst / proto changes")
		for i, mapFile in enumerate(vanilla):
			progress.step(i, len(vanilla), "checking " + os.path.basename(mapFile))
			mapName = os.path.splitext(os.path.basename(mapFile))[0].lower()
			current = os.path.join("maps", mapName + ".json")
			if mapName in mod_names or not os.path.exists(current):
				continue
			target = os.path.join(maps_out, mapName + ".json")
			try:
				fomap.exportMap(layers, mapFile, target)
			except Exception:
				traceback.print_exc()
				continue
			# keep it only where the mod changes the result (the image list is a set: fomap
			# writes it in no fixed order)
			for ext in (".json", ".images.json"):
				a, b = os.path.join(maps_out, mapName + ext), os.path.join("maps", mapName + ext)
				if not (os.path.exists(a) and os.path.exists(b)):
					continue
				if ext == ".images.json":
					same = set(json.load(open(a))) == set(json.load(open(b)))
				else:
					same = open(a, "rb").read() == open(b, "rb").read()
				if same:
					os.remove(a)
		if os.path.isdir(maps_out) and not os.listdir(maps_out):
			os.rmdir(maps_out)
	# endgame slides / death endings
	if any(re.search(r"(^|/)(endgame|enddeath)\.txt$|art/intrface/intrface\.lst$", r) for r in raw):
		tmp = os.path.join(out, "_endgame")
		for rel in ("data/endgame.txt", "data/enddeath.txt", "art/intrface/intrface.lst"):
			src = next((p for p in (os.path.join(d, rel) for d in layers) if os.path.exists(p)), None)
			if src:
				os.makedirs(os.path.dirname(os.path.join(tmp, rel)), exist_ok=True)
				shutil.copyfile(src, os.path.join(tmp, rel))
		os.makedirs(os.path.join(out, "lut"), exist_ok=True)
		convertEndgame.convert_endgame(tmp, os.path.join(out, "lut"))
		shutil.rmtree(tmp)
	# sound effects and music (Python ACM decoder); speech and movies need ffmpeg, as
	# the vanilla stages
	if os.path.isdir(os.path.join(data, "sound", "sfx")):
		info("  converting sound effects...")
		convertAudio.convertSfxDir(os.path.join(data, "sound", "sfx"), os.path.join(out, "audio", "sfx"))
	if os.path.isdir(os.path.join(data, "sound", "music")):
		convertAudio.convertMusicDir(os.path.join(data, "sound", "music"), os.path.join(out, "audio", "music"))
	ffmpeg = convertMovies.findFfmpeg()
	if (has("sound/speech/") or has("art/cuts/")) and ffmpeg is None:
		warn("ffmpeg not found - the mod's speech / movies are not converted")
	elif ffmpeg is not None:
		if os.path.isdir(os.path.join(data, "sound", "speech")):
			convertSpeech.convertAll(os.path.join(data, "sound", "speech"), os.path.join(out, "audio", "speech"))
		if os.path.isdir(os.path.join(data, "art", "cuts")):
			convertMovies.convertAll(os.path.join(data, "art", "cuts"), os.path.join(out, "art", "cuts"))
	# scripts: Lua next to the mod's .int; names from the UPU sources when fetched
	paths = sorted(glob.glob(os.path.join(data, "scripts", "*.int")))
	if paths:
		info("  decompiling %d scripts..." % len(paths))
		done, rows = 0, []
		for i, path in enumerate(paths):
			progress.step(i, len(paths), os.path.basename(path))
			try:
				text = int2lua.decompile_file(path, rows, base=lower, mod=True)
			except Exception as e:
				info("  %s stays bytecode: %s" % (os.path.basename(path), e))
				continue
			with open(os.path.splitext(path)[0] + ".lua", "w", encoding="utf-8", newline="\n") as fh:
				fh.write(text)
			done += 1
		info("  decompiled %d of %d scripts" % (done, len(paths)))
		if rows:
			int2lua.write_report(os.path.join(data, "scripts", "variable_names.tsv"), rows)

def add_to_mods_order(name):
	"""Lists a built mod in the project's mods/mods_order.txt (at the end: the highest
	priority), unless a line already names it, commented out or not."""
	path = os.path.join("mods", "mods_order.txt")
	lines = open(path, encoding="utf-8").read().splitlines() if os.path.exists(path) else []
	for line in lines:
		if re.sub(r"^[;#\s]+", "", line).split(";")[0].split("#")[0].strip().lower() == name:
			return
	lines.append(name)
	os.makedirs("mods", exist_ok=True)
	with open(path, "w", encoding="utf-8", newline="\n") as fh:
		fh.write("\n".join(lines) + "\n")
	info("Added %s to mods/mods_order.txt" % name)

def export_images(overwrite=True):
	if not overwrite and os.path.exists("art") and os.listdir("art"):
		info("Skipping image export - art/ already populated")
		return True

	# Export FRMs/FR[0-9]s

	try:
		palette = exportImagesPar.readPAL(os.path.join("data", "color.pal"))
	except IOError:
		error("Couldn't read data/color.pal")

	# Export them to art/, which will be created if it does not already exist.
	info("Converting images, please wait while this runs.")

	try:
		exportImagesPar.convertAll(palette, "data", "art", verbose=True)
	except Exception:
		traceback.print_exc()
		warn("Error when converting images (see traceback above). Will not finish converting images, but will continue setup.")
		return False

	# egg.frm, hilight1.frm and hilight2.frm hold blend weights, not colours: the palette
	# export above paints them as pictures (a far too strong egg, coloured dialogue
	# highlights), so export_mask_frms writes them again as alpha masks.
	try:
		export_mask_frms.main()
	except Exception:
		traceback.print_exc()
		warn("Error when exporting the egg / dialogue highlight masks (see traceback above).")
		return False

	return True

def stitch_worldmap(overwrite=True):
	if GAME == "dh1":
		return worldmap_dh1(overwrite)
	# art/intrface/wrldmp00-19.png (export_images) -> art/worldmap.png, the world map
	# play.html shows (tools/stitchWorldmap.py; CE worldmap.cc draws the same 20 tiles)
	outFile = os.path.join("art", "worldmap.png")
	if not overwrite and os.path.exists(outFile):
		info(f"Skipping world map - {outFile} already exists")
		return True
	try:
		stitchWorldmap.stitch("art", outFile)
		info("Wrote " + outFile)
	except Exception:
		traceback.print_exc()
		warn("Error stitching the world map (see traceback above; needs export_images first).")
	return True

def worldmap_dh1(overwrite=True):
	# Fallout 1 draws its world map from one picture, interface art 135 (fallout1-ce
	# worldmap.cc wmapids; art.cc art_get_name: the 136th line of intrface.lst), not 20 tiles
	outFile = os.path.join("art", "worldmap.png")
	if not overwrite and os.path.exists(outFile):
		info(f"Skipping world map - {outFile} already exists")
		return True
	try:
		with open(os.path.join("data", "art", "intrface", "intrface.lst"), encoding="latin-1") as fh:
			name = fh.read().splitlines()[135].split(";")[0].strip().lower()
		src = os.path.join("art", "intrface", os.path.splitext(name)[0] + ".png")
		shutil.copyfile(src, outFile)
		info("Wrote %s (from %s)" % (outFile, src))
	except Exception:
		traceback.print_exc()
		warn("Error writing the world map (see traceback above; needs export_images first).")
	return True

def make_cutouts(overwrite=True):
	if dh1_skips("make_cutouts", "the cutouts are pieces of Fallout 2's window art"):
		return True
	# art/intrface/*.png (export_images) -> art/intrface/cutout/<name>.png: pieces of window
	# backgrounds DH2 needs as images of their own (tools/makeCutouts.py CUTOUTS)
	try:
		n = makeCutouts.make_all("art", overwrite)
		info("Wrote %d interface cutout(s) to art/intrface/cutout" % n)
	except Exception:
		traceback.print_exc()
		warn("Error making the interface cutouts (see traceback above; needs export_images first).")
	return True

def export_fonts(overwrite=True):
	# data/font<N>.aaf / .fon -> art/fonts/font<N>_aaf|_fon.png + .json (src/ui/fontCore.ts).
	if not overwrite and os.path.exists(os.path.join("art", "fonts", "font1_aaf.json")):
		info("Skipping font export - art/fonts already populated")
		return True
	info("Converting fonts...")
	try:
		n = exportFonts.convert_all("data", os.path.join("art", "fonts"), verbose=False)
		info(f"Converted {n} font(s)")
	except Exception:
		traceback.print_exc()
		warn("Error when converting fonts (see traceback above). Will continue setup.")
		return False
	return True

def export_pros(overwrite=True):
	outFile = os.path.join("proto", "pro.json")
	if not overwrite and os.path.exists(outFile):
		info(f"Skipping PRO export - {outFile} already exists")
		return True

	# Export PROs

	info("Converting prototypes (PROs), please wait while this runs.")

	# Fallout 1 critter PROs end before damageType (fallout1-ce critter.cc critter_read_data)
	exportPRO.proto.FO1 = GAME == "dh1"
	exportPRO.extractPROs(os.path.join("data", "proto"), "proto")

	return True

def export_audio(overwrite=True):
	# DH2-specific conversion with tools/acmDecoder.py (CE sound_decoder.cc port; no
	# ffmpeg needed). SFX are decoded mono, as CE plays them (tools/acmMono.py).
	if not os.path.exists("data/sound/sfx") and not os.path.exists("data/sound/music"):
		warn("data/sound/{sfx,music} not found - run DAT extraction first")
		return True

	if not overwrite and os.path.exists("audio") and os.listdir("audio"):
		info("Skipping audio conversion - audio/ already populated")
		return True

	info("Converting ACM audio to WAV, please wait while this runs.")
	try:
		convertAudio.main()
	except Exception:
		traceback.print_exc()
		warn("Error converting audio (see traceback above). Will continue setup.")
	return True

def export_movies(overwrite=True):
	# CE ref: game_movie.cc gameMoviePlay — .MVE playback. Browsers can't decode
	# Interplay MVE, so convert to WebM (VP9/Opus) + a timer-rate JSON used for
	# subtitle/fade timing. Needs ffmpeg on PATH or ffmpeg.exe in the project root;
	# skipped with a warning otherwise.
	info("Converting MVE movies to WebM, please wait while this runs.")
	try:
		convertMovies.convertAll(overwrite=overwrite)
	except Exception:
		traceback.print_exc()
		warn("Error converting movies (see traceback above). Will continue setup.")
	return True

def export_speech(overwrite=True):
	# CE ref: lips.cc _lips_make_speech — talking-head speech ACM -> MP3 for the
	# lip-synced dialogue heads. Needs ffmpeg (as export_movies).
	info("Converting talking-head speech to MP3, please wait while this runs.")
	try:
		convertSpeech.convertAll(overwrite=overwrite)
	except Exception:
		traceback.print_exc()
		warn("Error converting speech (see traceback above). Will continue setup.")
	return True

def convert_lsts(overwrite=True):
	if not overwrite and os.path.exists("lut/lst") and os.listdir("lut/lst"):
		info("Skipping LST conversion - lut/lst/ already populated")
		return True

	info("Converting LST files to pre-baked JSON arrays...")
	try:
		if GAME == "dh1":
			convertLST.convert_lsts("data", os.path.join("lut", "lst"))
			sfx_list_dh1()
		else:
			convertLST.convert_lsts()
	except Exception:
		traceback.print_exc()
		warn("Error converting LST files (see traceback above). Will continue setup.")
	return True

def sfx_list_dh1():
	"""lut/lst/sound_sfx_sndlist.json for DH1. Fallout 1 ships no sound/sfx/sndlist.lst: the
	game writes it on first start from the sound/sfx/*.acm it finds (fallout1-ce sfxlist.cc
	sfxl_init, sfxl_get_names / sfxl_get_sizes). The same list, from the ACMs or, when
	--delete-originals removed them, the converted audio/sfx/*.wav. The engine reads its keys
	(audio.ts hasSfx / playSfxByName); `samples` is not read and stays 0."""
	out = os.path.join("lut", "lst", "sound_sfx_sndlist.json")
	if os.path.exists(os.path.join("data", "sound", "sfx", "sndlist.lst")):
		return  # an install that has one: convertLST converted it
	files = sorted(glob.glob(os.path.join("data", "sound", "sfx", "*.acm"))) or \
		sorted(glob.glob(os.path.join("audio", "sfx", "*.wav")))
	lookup = {}
	for f in files:
		stem = os.path.splitext(os.path.basename(f))[0].upper()
		lookup[stem] = {"file": stem + ".ACM", "filesize": os.path.getsize(f), "samples": 0}
	with open(out, "w", encoding="utf-8") as fh:
		json.dump(lookup, fh)
	info("Wrote %s (%d sound effects)" % (out, len(lookup)))

def convert_endgame_data(overwrite=True):
	if dh1_skips("convert_endgame", "Fallout 1 has no endgame.txt / enddeath.txt (fallout1-ce endgame.cc)"):
		return True
	info("Converting endgame.txt and enddeath.txt to JSON...")
	try:
		convertEndgame.convert_endgame("data", "lut")
	except Exception:
		traceback.print_exc()
		warn("Error converting endgame data (see traceback above). Will continue setup.")
	return True

def convert_gam_vars(overwrite=True):
	# data/data/vault13.gam -> data/gvars.json, data/maps/*.gam -> data/maps/*.mvars.json
	# (CE game.cc globalVarsRead; read by src/scripting.ts at runtime).
	if not overwrite and os.path.exists(os.path.join("data", "gvars.json")):
		info("Skipping GAM conversion - data/gvars.json already exists")
		return True
	info("Converting global and map variables (.gam -> JSON)...")
	try:
		parse_gam.convert_gam("data", "data" if GAME == "dh1" else None)
	except Exception:
		traceback.print_exc()
		warn("Error converting .gam files (see traceback above). Will continue setup.")
	return True

def decompile_scripts(overwrite=True):
	# data/scripts/*.int -> data/scripts/*.lua for the Lua script backend
	# (fallout2.cfg [dh2] script_backend=lua, src/lua/). Generated from the
	# user's own install like every other asset; a script that does not
	# decompile keeps running as .int.
	paths = sorted(glob.glob(os.path.join("data", "scripts", "*.int")))
	if not paths:
		warn("No data/scripts/*.int found - skipping script decompilation")
		return True
	info("Decompiling %d scripts to Lua..." % len(paths))
	done, failed = 0, 0
	rows = []  # the variable list: names and where they come from
	for i, path in enumerate(paths):
		progress.step(i, len(paths), os.path.basename(path))
		out = os.path.splitext(path)[0] + ".lua"
		if not overwrite and os.path.exists(out):
			continue
		warns = []
		try:
			text = int2lua.decompile_file(path, rows, warnings=warns, game=GAME)
		except Exception as e:
			failed += 1
			info("  %s stays bytecode: %s" % (os.path.basename(path), e))
			continue
		for wmsg in warns:  # a SCRIPT_FIXES entry that did not match (int2lua.unapplied_fixes)
			warn("  " + wmsg)
		with open(out, "w", encoding="utf-8", newline="\n") as fh:
			fh.write(text)
		done += 1
	info("Decompiled %d scripts to Lua (%d left as .int)" % (done, failed))
	if rows:
		report = os.path.join("data", "scripts", "variable_names.tsv")
		int2lua.write_report(report, rows)
		info("Variable names and their sources: %s" % report)
	return True

def write_config(overwrite=True):
	if dh1_skips("write_config", "DH1's settings file comes with the engine profile (Phase 2)"):
		return True
	# fallout2.cfg with CE defaults + [dh2]. Never replaces an existing file: it holds
	# the user's settings (CE gameConfigInit only writes defaults for missing keys).
	if fallout2Cfg.write_default_cfg("fallout2.cfg"):
		info("Wrote default fallout2.cfg")
	else:
		# the options added to DarkHarold2 since the file was written, with their comments
		added = fallout2Cfg.add_missing_options("fallout2.cfg")
		info("Keeping existing fallout2.cfg" + (" - added %s" % ", ".join(added) if added else ""))
	if fallout2Cfg.write_default_mods_order():
		info("Wrote mods/mods_order.txt (no mods)")
	return True

def export_maps(overwrite=True):
	# Export MAPs

	info("Converting map files, please wait while this runs.")

	if not os.path.exists("maps"):
		os.mkdir("maps")

	# CE loads maps only through data/data/maps.txt (map.cc mapLoadById /
	# _map_get_index_of). The vanilla data also ships two unlisted leftovers,
	# newr1a.map and newr2a.map, in an older broken format; an unlisted map that
	# fails is noted in one line instead of a traceback.
	listed = set()
	try:
		with open(os.path.join("data", "data", "maps.txt"), encoding="latin-1") as fh:
			for line in fh:
				m = re.match(r"\s*map_name\s*=\s*(\S+)", line, re.IGNORECASE)
				if m:
					listed.add(m.group(1).lower())
	except OSError:
		listed = None  # no maps.txt: treat every map as listed

	mapFiles = glob.glob(os.path.join("data", "maps", "*.map"))
	for i, mapFile in enumerate(mapFiles):
		progress.step(i, len(mapFiles), os.path.basename(mapFile))
		mapName = os.path.basename(mapFile).lower()
		outFile = os.path.join("maps", os.path.splitext(mapName)[0] + ".json")

		if not overwrite and os.path.exists(outFile):
			continue

		inMapsTxt = listed is None or os.path.splitext(mapName)[0] in listed
		# fomap prints its progress; held back so an unused map's failure stays quiet
		captured = io.StringIO()
		try:
			with contextlib.redirect_stdout(captured), contextlib.redirect_stderr(captured):
				fomap.exportMap("data", mapFile, outFile)
			info(f"Converting map {mapFile}, will write the result to {outFile}")
			sys.stdout.write(captured.getvalue())
		except Exception:
			if not inMapsTxt:
				info(f"Skipped map {mapFile}: not in data/data/maps.txt (unused by the game) and not convertible")
				continue
			info(f"Converting map {mapFile}, will write the result to {outFile}")
			sys.stdout.write(captured.getvalue())
			traceback.print_exc()
			warn("Error converting map %s (see traceback above). Will continue converting the rest." % mapFile)

	return True

def _typescript_version(path):
	# the "version" of a package.json / package-lock.json entry, or None
	try:
		with open(path, encoding="utf-8") as f:
			data = json.load(f)
	except (OSError, ValueError):
		return None
	if path.endswith("package-lock.json"):
		data = data.get("packages", {}).get("node_modules/typescript", {})
	return data.get("version")

def compile_ts(overwrite=True):
	if GAME == "dh1":  # the engine is shared: compile it in the project root
		here = os.getcwd()
		os.chdir(REPO_ROOT)
		try:
			return _compile_ts()
		finally:
			os.chdir(here)
	return _compile_ts()

def _compile_ts():
	# src/**/*.ts -> js/ (play.html loads js/main.js). npm install first when
	# node_modules has no TypeScript yet, or another version than package-lock.json
	# pins (a checkout from before an upgrade: an old tsc reports false errors).
	# Always compiles: tsc is quick and js/ must match src/.
	import subprocess
	npm = shutil.which("npm")
	node = shutil.which("node")
	if npm is None or node is None:
		warn("node.js not found (https://nodejs.org) - TypeScript not compiled. "
		     "Install it, then run `npm install` and `npx tsc` in the project folder.")
		return False
	tsc = os.path.join("node_modules", "typescript", "bin", "tsc")
	installed = _typescript_version(os.path.join("node_modules", "typescript", "package.json"))
	wanted = _typescript_version("package-lock.json")
	if wanted is not None and installed is not None and installed != wanted:
		info("node_modules has TypeScript %s, package-lock.json pins %s" % (installed, wanted))
	if not os.path.exists(tsc) or (wanted is not None and installed != wanted):
		info("Installing the TypeScript compiler (npm install)...")
		progress.busy("npm install")
		sys.stdout.flush()  # our lines before the tool's
		if subprocess.run([npm, "install", "--no-audit", "--no-fund"]).returncode != 0 or not os.path.exists(tsc):
			warn("npm install failed (see above) - TypeScript not compiled.")
			return False
	info("Compiling TypeScript (tsc -> js/)...")
	progress.busy("tsc")
	sys.stdout.flush()  # our lines before the tool's
	if subprocess.run([node, tsc]).returncode != 0:
		warn("tsc reported errors (see above); js/ may be incomplete.")
		return False
	info("Compiled the TypeScript to js/")
	return True

# Raw extracted source files that are fully superseded by converted output
# (art/*.png, proto/pro.json, maps/*.json, audio/*.wav) and confirmed never
# read directly by the running engine (grepped against src/*.ts). This is a
# deliberate allowlist, NOT a blanket "delete data/" — data/scripts/*.int
# (script bytecode), data/text/** (dialog/message files), data/data/*.txt
# (lookup tables), and data/gvars.json are all read directly at runtime by
# the engine and must never be deleted.
DELETE_ORIGINALS_GLOBS = [
	"data/art/**/*.frm",
	"data/art/**/*.fr[0-9]",
	"data/proto/**/*.pro",
	"data/maps/*.map",       # exact suffix - never matches *.mvars.json
	"data/sound/**/*.acm",
	"data/sound/**/*.ACM",
]

def find_originals():
	"""Return the list of raw source files eligible for deletion (see
	DELETE_ORIGINALS_GLOBS). Pure query, deletes nothing."""
	# *.acm and *.ACM match the same files on a case-insensitive file system
	# (Windows), so dedupe on the normalised path or every ACM is listed twice.
	found, seen = [], set()
	for pattern in DELETE_ORIGINALS_GLOBS:
		for path in glob.glob(pattern, recursive=True):
			key = os.path.normcase(os.path.abspath(path))
			if key not in seen:
				seen.add(key)
				found.append(path)
	return found

def delete_originals(paths=None):
	"""Delete raw source files already converted to their final output
	format. Call find_originals() first to preview what will be removed -
	this function performs no confirmation itself, callers (CLI/GUI) own
	that responsibility."""
	if paths is None:
		paths = find_originals()
	deleted, failed = 0, 0
	for i, path in enumerate(paths):
		progress.step(i, len(paths), path)
		try:
			os.remove(path)
			deleted += 1
		except OSError as e:
			warn(f"Could not delete {path}: {e}")
			failed += 1
	info(f"Deleted {deleted} original source file(s)" + (f", {failed} failed" if failed else ""))
	return deleted, failed

# Stage name -> function, in pipeline order. Shared by the CLI (--stages)
# and tools/pipeline_gui.py, which shells out to this script as a
# subprocess so a setup_check() failure (sys.exit via error()) only ends
# the child process, never the GUI itself.
STAGES = {
	"crit_table": parse_crit_table,
	"extract_dats": extract_dats,
	"export_images": export_images,
	"stitch_worldmap": stitch_worldmap,
	"make_cutouts": make_cutouts,
	"export_fonts": export_fonts,
	"export_pros": export_pros,
	"export_maps": export_maps,
	"export_audio": export_audio,
	"export_movies": export_movies,
	"export_speech": export_speech,
	"convert_lsts": convert_lsts,
	"convert_endgame": convert_endgame_data,
	"convert_gam": convert_gam_vars,
	"decompile_scripts": decompile_scripts,
	"write_config": write_config,
	"build_mods": build_mods,
	"compile_ts": compile_ts,
}

# Stages run by default when --stages is not given: all of them. (export_audio was
# opt-in while it needed acm2wav.exe; it decodes ACM in Python now.)
DEFAULT_STAGES = list(STAGES)

def main():
	global SRC_DIR, NO_EXTRACT_DAT, NO_EXPORT_IMAGES, NO_MODS, GAME
	# a converter's non-ASCII message must not end the run when the output is a
	# file or pipe in a legacy code page (the GUI, a redirected log)
	for stream in (sys.stdout, sys.stderr):
		try:
			stream.reconfigure(errors="replace")
		except AttributeError:
			pass

	import argparse
	parser = argparse.ArgumentParser(description="Import Fallout 2 game data into DarkHarold2's pre-baked asset format.")
	parser.add_argument("install_dir", help="Path to the Fallout 2 installation directory")
	parser.add_argument("--game", choices=sorted(GAME_ROOTS), default="dh2",
		help="dh2: a Fallout 2 install (default). dh1: a Fallout 1 install, written to games/dh1/ (wiki/dh1_plan.md). "
		     "dh1demo: the 1997 Fallout demo's folder (Falldemo.dat), written to games/dh1demo/ over DH1's data")
	parser.add_argument("--no-extract-dat", action="store_true", help="Skip extracting master.dat/critter.dat (use existing data/)")
	parser.add_argument("--no-export-images", action="store_true", help="Skip FRM-to-PNG image export")
	parser.add_argument("--no-mods", action="store_true",
		help="Build no mod folders from the install's mods/mods_order.txt (e.g. the Unofficial Patch): the vanilla game only")
	parser.add_argument("--stages", default=None,
		help="Comma-separated list of stages to run (default: all). "
		     "Choices: " + ",".join(STAGES))
	parser.add_argument("--overwrite", dest="overwrite", action="store_true", default=True,
		help="Regenerate every output file even if it already exists (default)")
	parser.add_argument("--skip-existing", dest="overwrite", action="store_false",
		help="Skip a stage if its output already exists, instead of regenerating it")
	parser.add_argument("--delete-originals", action="store_true",
		help="After conversion, delete raw source files already converted "
		     "(data/**/*.frm, *.pro, *.map, *.acm) - not needed for a real "
		     "install. Prompts for confirmation unless --yes is also given.")
	parser.add_argument("--yes", action="store_true", help="Don't prompt for confirmation before --delete-originals")

	args = parser.parse_args(sys.argv[1:])

	SRC_DIR = os.path.abspath(args.install_dir)
	GAME = args.game
	NO_EXTRACT_DAT = args.no_extract_dat
	NO_EXPORT_IMAGES = args.no_export_images
	NO_MODS = args.no_mods

	if args.stages:
		selected = [s.strip() for s in args.stages.split(",") if s.strip()]
		for s in selected:
			if s not in STAGES:
				error(f"Unknown stage: {s}. Choices: {', '.join(STAGES)}")
	else:
		selected = list(DEFAULT_STAGES)
		if NO_EXPORT_IMAGES and "export_images" in selected:
			selected.remove("export_images")

	if GAME != "dh2":
		# every stage writes relative to the working directory (data/, art/, ...); the
		# project's own ffmpeg.exe stays findable for export_movies / export_speech
		root = os.path.join(REPO_ROOT, GAME_ROOTS[GAME])
		os.makedirs(root, exist_ok=True)
		os.chdir(root)
		os.environ["PATH"] = REPO_ROOT + os.pathsep + os.environ.get("PATH", "")
		info("Writing %s to %s" % (GAME.upper(), root))

	if GAME == "dh1demo":
		progress.busy("building the DH1 demo")
		build_dh1demo()
		return

	# the GUI's progress bars: one step per stage, plus deleting the originals
	count = len(selected) + (1 if args.delete_originals else 0)
	progress.busy("checking the install")
	setup_check()
	for i, name in enumerate(selected):
		progress.stage(i + 1, count, name)
		STAGES[name](overwrite=args.overwrite)

	if args.delete_originals:
		progress.stage(count, count, "delete_originals")
		originals = find_originals()
		if not originals:
			info("No original source files found to delete.")
		else:
			proceed = args.yes
			if not proceed:
				resp = input(f"This will permanently delete {len(originals)} raw source "
					f"file(s) already converted to art/proto/maps/audio output. Continue? [y/N] ")
				proceed = resp.strip().lower() == "y"
			if proceed:
				delete_originals(originals)
			else:
				info("Skipped deleting originals.")

	info("")
	info("Setup complete. Please review the messages above, looking for any warnings.")
	if "compile_ts" not in selected:
		info("Please run tsc after this to compile the source files.")

if __name__ == "__main__":
	main()