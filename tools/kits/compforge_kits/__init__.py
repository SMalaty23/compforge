"""CompForge's kit maker: kit textures painted from a club's colours (CLAUDE.md section 10).

It reads one sample kit set that FET exported (reference/kits), works out where the parts of
the shirt lie in its texture, and paints new shirts onto that layout. Nothing here reaches the
network, and the only thing it needs besides Python is Pillow.
"""

#: The form of kits.json, the list of kits an export asks for.
MANIFEST_FORMAT = "compforge-kits/1"
