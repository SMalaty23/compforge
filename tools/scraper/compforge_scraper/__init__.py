"""CompForge scraper tools (CLAUDE.md section 9): the real world into data/world.db.

Standard library only, so nothing has to be installed. Nothing in here reaches the
network on import; the one module that does is named in the README.
"""

__all__ = ["BUNDLE_FORMAT", "SCHEMA_VERSION"]

#: The `format` of a bundle file this version reads and writes.
BUNDLE_FORMAT = "compforge-world/1"

#: `PRAGMA user_version` of a world.db made by this version. 2 added squad_players; 3 added a club's
#: kit maker and sponsor; 4 added club_assets, a club's crest; 5 added national_teams, national_squads and
#: national_assets, the men's national teams. An older file gets what it lacks the next time it is opened.
SCHEMA_VERSION = 5
