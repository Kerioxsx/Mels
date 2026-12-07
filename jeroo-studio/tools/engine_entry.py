"""Entry script for the frozen engine (PyInstaller): `__main__.py` uses
relative imports, so the package is imported by name here."""

from jeroo_engine.__main__ import main

if __name__ == "__main__":
    main()
