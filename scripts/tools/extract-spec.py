from docx import Document
from argparse import ArgumentParser

parser = ArgumentParser(description="Extract paragraphs and tables from a Word document.")
parser.add_argument("document", help="Path to the .docx file")
doc = Document(parser.parse_args().document)
print("== PARAGRAPHS ==")
for i, p in enumerate(doc.paragraphs):
    if p.text.strip():
        style = p.style.name if p.style is not None else "None"
        print(f"[{i}] ({style}) {p.text}")
print("\n== TABLES ==")
for ti, table in enumerate(doc.tables):
    print(f"\n--- Table {ti} ({len(table.rows)}x{len(table.columns)}) ---")
    for row in table.rows:
        cells = []
        for c in row.cells:
            cells.append(" / ".join(p.text.strip() for p in c.paragraphs if p.text.strip()))
        print(" | ".join(cells))
