"""CompForge's kit maker: the textures of a club's real kits (CLAUDE.md section 10, KITS.md).

It reads one sample kit set that FET exported (reference/kits), works out where the parts of
the shirt lie in its texture, and paints new shirts onto that layout, with the club's crest,
the maker's logo and the sponsors from the kit library (data/kits/library). Nothing here
reaches the network, and the only thing it needs besides Python is Pillow.
"""

#: The form of kits.json, the list of kits an export asks for.
MANIFEST_FORMAT = "compforge-kits/2"
#: The form of crests.json, the list of clubs whose crests an export asks for (CRESTS_FORMAT in the engine).
CRESTS_FORMAT = "compforge-crests/1"
