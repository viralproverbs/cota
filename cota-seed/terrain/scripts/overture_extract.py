"""Pull roads, river/lake outlines and place names for the Paraguay River region from Overture Maps (OpenStreetMap-based, ODbL).
Writes roads.parquet, water.parquet and places.parquet next to this script's working directory. Needs: pip install duckdb.
Update RELEASE to the newest folder under s3://overturemaps-us-west-2/release/."""
import duckdb
RELEASE = "2026-12-16.0"
W, S, E, N = -59.05, -27.65, -56.85, -19.95
R = f"s3://overturemaps-us-west-2/release/{RELEASE}"
con = duckdb.connect()
con.execute("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial; SET s3_region='us-west-2';")
BOX = f"bbox.xmin < {E} AND bbox.xmax > {W} AND bbox.ymin < {N} AND bbox.ymax > {S}"
con.execute(f"""COPY (SELECT id, class, subclass, names.primary AS name, ST_AsWKB(geometry) AS wkb
  FROM read_parquet('{R}/theme=transportation/type=segment/*', hive_partitioning=1) WHERE subtype='road' AND {BOX})
  TO 'roads.parquet' (FORMAT parquet)""")
con.execute(f"""COPY (SELECT subtype, class, names.primary AS name, ST_AsWKB(geometry) AS wkb
  FROM read_parquet('{R}/theme=base/type=water/*', hive_partitioning=1)
  WHERE {BOX} AND ST_GeometryType(geometry) IN ('POLYGON','MULTIPOLYGON')) TO 'water.parquet' (FORMAT parquet)""")
con.execute(f"""COPY (SELECT id, subtype, class, names.primary AS name, population, ST_X(geometry) lon, ST_Y(geometry) lat
  FROM read_parquet('{R}/theme=divisions/type=division/*', hive_partitioning=1) WHERE {BOX}) TO 'places.parquet' (FORMAT parquet)""")
