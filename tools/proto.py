"""
Copyright 2014 darkf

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

# Parser/converter for Fallout 1 and 2 .PRO files to a JSON format

# Fallout 1 mode
FO1 = False
# The 1997 Fallout demo's protos (Falldemo.dat, wiki/dh1_plan.md "DH1 demo"), an older layout
# that fallout1-ce does not read: items and scenery have no sound byte after their common fields,
# and critters end after bodyType (no XP value, no kill type). Found by comparing the demo's
# files with the full game's of the same pid; every demo proto then reads to its end. Also FO1.
DEMO = False

def readSoundID(f):
	"""The one-byte sound id (CE proto.cc protoRead soundId); absent in the demo's protos."""
	return 0 if DEMO else ord(f.read(1))

from io import BufferedReader
import sys, os, struct, json
from typing import Any, Dict

def read16(f):
	return struct.unpack("!h", f.read(2))[0]

def read32(f: BufferedReader):
	return struct.unpack("!l", f.read(4))[0]

def read16At(buf, idx):
	return struct.unpack('!h', buf[idx:idx + 2])[0]

def read32At(buf, idx):
	return struct.unpack('!l', buf[idx:idx + 4])[0]

TYPE_ITEM = 0
TYPE_CRITTER = 1
TYPE_SCENERY = 2
TYPE_WALL = 3
TYPE_TILE = 4
TYPE_MISC = 5

SUBTYPE_ARMOR = 0
SUBTYPE_CONTAINER = 1
SUBTYPE_DRUG = 2
SUBTYPE_WEAPON = 3
SUBTYPE_AMMO = 4
SUBTYPE_MISC = 5
SUBTYPE_KEY = 6

SCENERY_DOOR = 0
SCENERY_STAIRS = 1
SCENERY_ELEVATOR = 2
SCENERY_LADDER_BOTTOM = 3
SCENERY_LADDER_TOP = 4
SCENERY_GENERIC = 5

def readScenery(f):
	obj = {}

	# CE ref: proto.cc protoRead() OBJ_TYPE_SCENERY — single int32 read.
	# proto_types.h SceneryProto.extendedFlags (flags_ext).
	obj["extendedFlags"] = read32(f)
	obj["scriptPID"] = read32(f)
	obj["subType"] = read32(f)
	obj["materialID"] = read32(f)
	obj["soundID"] = readSoundID(f)

	if obj["subType"] == SCENERY_DOOR:
		obj["walkthroughFlag"] = read32(f)
		# 4-byte unknown
	elif obj["subType"] == SCENERY_STAIRS:
		obj["destination"] = read32(f)
		obj["destinationMap"] = read32(f)
	elif obj["subType"] == SCENERY_ELEVATOR:
		obj["elevatorType"] = read32(f)
		obj["elevatorLevel"] = read32(f)
	elif obj["subType"] == SCENERY_LADDER_BOTTOM or obj["subType"] == SCENERY_LADDER_TOP:
		obj["destination"] = read32(f)
	elif obj["subType"] == SCENERY_GENERIC:
		pass # only 4-byte unknown

	return obj

def readWall(f):
	obj = {}

	# CE ref: proto.cc protoRead() OBJ_TYPE_WALL — read immediately after the
	# common header fields (lightDistance/lightIntensity/flags), which
	# readPRO() already consumes before dispatching here.
	obj["extendedFlags"] = read32(f)
	obj["scriptID"] = read32(f) # sid
	obj["material"] = read32(f)

	return obj

def readTile(f):
	obj = {}

	# CE ref: proto.cc:1719 protoRead() OBJ_TYPE_TILE — `flags` is read at the
	# readPRO() level for this type (TileProto lacks lightDistance/lightIntensity);
	# this continues with the remaining 3 fields. (Restored 2026-10-06, PS3.)
	obj["extendedFlags"] = read32(f)
	obj["scriptID"] = read32(f) # sid
	obj["material"] = read32(f)

	return obj

def readMisc(f):
	obj = {}

	# CE ref: proto.cc protoRead() OBJ_TYPE_MISC — read right after the common
	# lightDistance/lightIntensity/flags header. (Restored 2026-10-06, PS4.)
	obj["extendedFlags"] = read32(f)

	return obj

def readDrugEffect(f):
	obj = {}
	
	obj["duration"] = read32(f)
	obj["amount0"] = read32(f)
	obj["amount1"] = read32(f)
	obj["amount2"] = read32(f)

	return obj

def readItem(f: BufferedReader):
	obj: Dict[str, Any] = {}

	# CE proto.cc protoItemDataRead: extendedFlags is a big-endian int32 whose low
	# byte is attackMode; keep the other three bytes as raw ints (bytes[i] is an int).
	flagsExt = f.read(3)
	attackMode = ord(f.read(1))
	scriptID = read32(f)
	objSubType = read32(f)
	materialID = read32(f)
	size = read32(f)
	weight = read32(f)
	cost = read32(f)
	invFRM = read32(f)
	soundID = readSoundID(f)

	obj["itemFlags"] = flagsExt[0]
	obj["actionFlags"] = flagsExt[1]
	obj["weaponFlags"] = flagsExt[2]
	obj["attackMode"] = attackMode
	obj["scriptID"] = scriptID
	obj["subType"] = objSubType
	obj["materialID"] = materialID
	obj["size"] = size
	obj["weight"] = weight
	obj["cost"] = cost
	obj["invFRM"] = invFRM
	obj["soundID"] = soundID

	if objSubType == SUBTYPE_WEAPON:
		obj["animCode"] = read32(f)
		obj["minDmg"] = read32(f)
		obj["maxDmg"] = read32(f)
		obj["dmgType"] = read32(f)
		obj["maxRange1"] = read32(f)
		obj["maxRange2"] = read32(f)
		obj["projPID"] = read32(f)
		obj["minST"] = read32(f)
		obj["APCost1"] = read32(f)
		obj["APCost2"] = read32(f)
		obj["critFail"] = read32(f)
		obj["perk"] = read32(f)
		obj["rounds"] = read32(f)
		obj["caliber"] = read32(f)
		obj["ammoPID"] = read32(f)
		obj["maxAmmo"] = read32(f)
		obj["soundID"] = ord(f.read(1))
	elif objSubType == SUBTYPE_AMMO:
		obj["caliber"] = read32(f)
		obj["quantity"] = read32(f)
		obj["AC modifier"] = read32(f)
		obj["DR modifier"] = read32(f)
		obj["damMult"] = read32(f)
		obj["damDiv"] = read32(f)
	elif objSubType == SUBTYPE_ARMOR:
		obj["AC"] = read32(f)
		obj["stats"] = {}
		for stat in ["DR Normal", "DR Laser", "DR Fire",
					 "DR Plasma", "DR Electrical", "DR EMP", "DR Explosive",
					 "DT Normal", "DT Laser", "DT Fire", "DT Plasma", "DT Electrical",
				 	 "DT EMP", "DT Explosive"]:
			obj["stats"][stat] = read32(f)

		obj["perk"] = read32(f)
		obj["maleFID"] = read32(f)
		obj["femaleFID"] = read32(f)
	elif objSubType == SUBTYPE_DRUG and DEMO:
		# The demo's drugs are 9 words, not 17. Read as three (stat, amount) pairs, the
		# immediate effects; the last three words are 0 in every demo drug and stay unread.
		# No delayed effects, no addiction (the full game's fields read as none). An inference
		# from the files: the demo's Stimpak is (35, 12), its HP +12; the full game's heals
		# a random 10-20 (stat0 -2). See wiki/dh1_plan.md "DH1 demo".
		for i in range(3):
			obj["stat%d" % i] = read32(f)
			obj["amount%d" % i] = read32(f)
		for i in range(3):
			read32(f)
		none = {"duration": 0, "amount0": 0, "amount1": 0, "amount2": 0}
		obj["firstDelayed"] = dict(none)
		obj["secondDelayed"] = dict(none)
		obj["addictionRate"] = 0
		obj["addictionEffect"] = -1
		obj["addictionOnset"] = 0
	elif objSubType == SUBTYPE_DRUG:
		obj["stat0"] = read32(f)
		obj["stat1"] = read32(f)
		obj["stat2"] = read32(f)

		obj["amount0"] = read32(f)
		obj["amount1"] = read32(f)
		obj["amount2"] = read32(f)

		obj["firstDelayed"] = readDrugEffect(f)
		obj["secondDelayed"] = readDrugEffect(f)

		obj["addictionRate"] = read32(f)
		obj["addictionEffect"] = read32(f)
		obj["addictionOnset"] = read32(f)

	elif objSubType == SUBTYPE_CONTAINER:
		# CE ref: proto.cc protoItemDataRead ITEM_TYPE_CONTAINER
		obj["maxSize"] = read32(f)
		obj["openFlags"] = read32(f)
	elif objSubType == SUBTYPE_MISC:
		# CE ref: proto.cc protoItemDataRead ITEM_TYPE_MISC
		obj["powerTypePid"] = read32(f)
		obj["powerType"] = read32(f)
		obj["charges"] = read32(f)
	elif objSubType == SUBTYPE_KEY:
		# CE ref: proto.cc protoItemDataRead ITEM_TYPE_KEY
		obj["keyCode"] = read32(f)

	#else:
	#	print "warning: unhandled item subtype", objSubType

	return obj

def readCritterStats(f):
	stats = {}

	for stat in ["STR", "PER", "END", "CHR", "INT", "AGI", "LUK", "HP", "AP",
				 "AC", "Unarmed", "Melee", "Carry", "Sequence", "Healing Rate",
				 "Critical Chance", "Better Criticals"]:
		stats[stat] = read32(f)

	for stat in ["DT Normal", "DT Laser", "DT Fire", "DT Plasma", "DT Electrical",
				 "DT EMP", "DT Explosive", "DR Normal", "DR Laser", "DR Fire",
				 "DR Plasma", "DR Electrical", "DR EMP", "DR Explosive",
				 "DR Radiation", "DR Poison"]:
		stats[stat] = read32(f)

	return stats

def readCritterSkills(f):
	skills = {}
	for skill in ["Small Guns", "Big Guns", "Energy Weapons", "Unarmed",
				  "Melee", "Throwing", "First Aid", "Doctor", "Sneak",
				  "Lockpick", "Steal", "Traps", "Science", "Repair",
				  "Speech", "Barter", "Gambling", "Outdoorsman"]:
		skills[skill] = read32(f)
	return skills

def readCritter(f):
	obj = {}

	obj["actionFlags"] = read32(f)
	obj["scriptID"] = read32(f)
	obj["headFID"] = read32(f)
	obj["AI"] = read32(f)
	obj["team"] = read32(f)
	obj["flags"] = read32(f)

	obj["baseStats"] = readCritterStats(f)

	obj["age"] = read32(f)
	obj["gender"] = read32(f)

	obj["bonusStats"] = readCritterStats(f)
	obj["bonusAge"] = read32(f)
	obj["bonusGender"] = read32(f)

	obj["skills"] = readCritterSkills(f)

	obj["bodyType"] = read32(f)
	if DEMO:  # the demo's critters end here (see DEMO): no XP for a kill, the kill type of none
		obj["XPValue"] = 0
		obj["killType"] = -1
		obj["damageType"] = None
		return obj
	obj["XPValue"] = read32(f)
	obj["killType"] = read32(f)

	# CE ref: critter.cc:1064 protoCritterDataRead — damageType (native unarmed
	# damage type, e.g. Floater/Floating Eye Bot) is read unconditionally, not gated
	# on killType. Two vanilla protos (Sentry Bot, Weak Brahmin) are 4 bytes short;
	# CE treats the failed read as DAMAGE_TYPE_NORMAL (critter.cc:1086-1088).
	# (Restored 2026-10-06 — reverted to the killType gate in b282cca.)
	if FO1:
		obj["damageType"] = None
	else:
		damageTypeBytes = f.read(4)
		if len(damageTypeBytes) == 4:
			obj["damageType"] = struct.unpack("!l", damageTypeBytes)[0]
		else:
			obj["damageType"] = 0 # DAMAGE_TYPE_NORMAL

	return obj

def readPRO(f: BufferedReader):
	obj = {}

	objectTypeAndID = read32(f)
	textID = read32(f)
	frmTypeAndID = read32(f)

	pid = objectTypeAndID & 0xffff
	objType = (objectTypeAndID >> 24) & 0xff

	obj["pid"] = pid
	obj["textID"] = textID
	obj["type"] = objType

	frmPID = frmTypeAndID & 0xffff
	frmType = (frmTypeAndID >> 24) & 0xff
	obj["frmPID"] = frmPID
	obj["frmType"] = frmType

	# CE ref: proto.cc:1663 protoRead — the true common prefix is only
	# pid/messageId/fid. TileProto (proto_types.h:423) has no
	# lightDistance/lightIntensity, so tiles read flags directly.
	if objType == TYPE_TILE:
		obj["flags"] = read32(f)
		obj["extra"] = readTile(f)
		return obj

	# CE name is `lightDistance` (proto_types.h); scripting.ts proto_data() reads it.
	obj["lightDistance"] = read32(f)
	obj["lightIntensity"] = read32(f)
	obj["flags"] = read32(f)

	#print "type:", objType

	if objType == TYPE_ITEM:
		obj["extra"] = readItem(f)
	elif objType == TYPE_CRITTER:
		obj["extra"] = readCritter(f)
	elif objType == TYPE_SCENERY:
		obj["extra"] = readScenery(f)
	elif objType == TYPE_WALL:
		obj["extra"] = readWall(f)
	elif objType == TYPE_MISC:
		obj["extra"] = readMisc(f)
	else:
		print(f"unhandled type {objType}")

	return obj

def main():
	if len(sys.argv) != 2:
		print(f"USAGE: {sys.argv[0]} PRO")
		sys.exit(1)

	with open(sys.argv[1], "rb") as f:
		print(json.dumps(readPRO(f)))

if __name__ == '__main__':
	main()