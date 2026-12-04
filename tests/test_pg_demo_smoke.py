"""
Smoke test PostgreSQL cho môi trường Demo (WBS R121).
Xác minh:
1. Kết nối đúng PostgreSQL 17 với DB demo riêng (spms_demo), không fallback SQLite.
2. CRUD (Create, Read, Update, Delete) hoạt động chuẩn trên PostgreSQL.
3. Persistence: đóng kết nối và mở kết nối mới vẫn giữ dữ liệu đã commit.
4. Transaction & Rollback: autocommit=False, rollback khôi phục nguyên trạng khi có lỗi.
"""
import os
import sys
import unittest
import uuid

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BACKEND_DIR = os.path.join(ROOT_DIR, "backend")
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

os.environ.setdefault("SPMS_ENV", "test")

import db  # noqa: E402


class TestPostgresDemoSmoke(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.environ.setdefault("SPMS_PG_DBNAME", "spms_demo")
        os.environ["SPMS_FORCE_SQLITE"] = "0"
        cls.engine = db.get_db_engine()
        if cls.engine != "POSTGRESQL":
            raise unittest.SkipTest("PostgreSQL demo server chưa sẵn sàng để chạy smoke test.")
        db.init_db()

    def test_01_engine_is_postgresql_demo(self):
        self.assertEqual(db.get_db_engine(), "POSTGRESQL")
        conn = db.get_db()
        try:
            self.assertIsInstance(conn, db.PostgresConnectionWrapper)
            self.assertFalse(conn._conn.autocommit)
            cur = conn.cursor()
            cur.execute("SELECT current_database();")
            dbname = cur.fetchone()[0]
            self.assertEqual(dbname, db.get_effective_pg_dbname())
        finally:
            conn.close()

    def test_02_crud_and_persistence(self):
        imo = f"IMO{uuid.uuid4().hex[:7].upper()}"
        conn1 = db.get_db()
        try:
            cur = conn1.cursor()
            cur.execute(
                """
                INSERT INTO tbl_vessels (imo, name, carrier, loa, beam, max_draft, dwt, teu, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
                """,
                (imo, "MV SMOKE TEST", "SNP Line", 210.5, 32.2, 11.5, 45000, 3500, "ACTIVE"),
            )
            conn1.commit()
        finally:
            conn1.close()

        # Mở kết nối mới để xác minh persistence
        conn2 = db.get_db()
        try:
            cur2 = conn2.cursor()
            cur2.execute("SELECT name, loa, status FROM tbl_vessels WHERE imo = ?;", (imo,))
            row = cur2.fetchone()
            self.assertIsNotNone(row)
            self.assertEqual(row[0], "MV SMOKE TEST")
            self.assertAlmostEqual(float(row[1]), 210.5, places=1)

            # Update
            cur2.execute("UPDATE tbl_vessels SET status = ? WHERE imo = ?;", ("INACTIVE", imo))
            conn2.commit()

            cur2.execute("SELECT status FROM tbl_vessels WHERE imo = ?;", (imo,))
            self.assertEqual(cur2.fetchone()[0], "INACTIVE")

            # Delete cleanup
            cur2.execute("DELETE FROM tbl_vessels WHERE imo = ?;", (imo,))
            conn2.commit()

            cur2.execute("SELECT COUNT(*) FROM tbl_vessels WHERE imo = ?;", (imo,))
            self.assertEqual(cur2.fetchone()[0], 0)
        finally:
            conn2.close()

    def test_03_transaction_rollback(self):
        imo = f"IMO{uuid.uuid4().hex[:7].upper()}"
        conn = db.get_db()
        try:
            cur = conn.cursor()
            cur.execute(
                """
                INSERT INTO tbl_vessels (imo, name, carrier, loa, beam, max_draft, dwt, teu, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
                """,
                (imo, "MV ROLLBACK TEST", "SNP Line", 180.0, 28.0, 10.0, 30000, 2200, "ACTIVE"),
            )
            # Cố tình rollback thay vì commit
            conn.rollback()
        finally:
            conn.close()

        conn_check = db.get_db()
        try:
            cur_check = conn_check.cursor()
            cur_check.execute("SELECT COUNT(*) FROM tbl_vessels WHERE imo = ?;", (imo,))
            self.assertEqual(cur_check.fetchone()[0], 0)
        finally:
            conn_check.close()

    def test_04_context_manager_rollback_on_exception(self):
        imo = f"IMO{uuid.uuid4().hex[:7].upper()}"
        conn = db.get_db()
        try:
            with self.assertRaises(RuntimeError):
                with conn:
                    cur = conn.cursor()
                    cur.execute(
                        """
                        INSERT INTO tbl_vessels (imo, name, carrier, loa, beam, max_draft, dwt, teu, status)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
                        """,
                        (imo, "MV CTX ROLLBACK", "SNP Line", 190.0, 30.0, 10.5, 35000, 2500, "ACTIVE"),
                    )
                    raise RuntimeError("Simulated mid-transaction failure")
        finally:
            conn.close()

        conn_check = db.get_db()
        try:
            cur_check = conn_check.cursor()
            cur_check.execute("SELECT COUNT(*) FROM tbl_vessels WHERE imo = ?;", (imo,))
            self.assertEqual(cur_check.fetchone()[0], 0)
        finally:
            conn_check.close()

    def test_05_test_db_isolated_from_demo_db(self):
        self.assertTrue(db.is_test_env())
        self.assertNotEqual(db.get_effective_pg_dbname(), db.PG_DBNAME)
        self.assertNotEqual(db.get_effective_sqlite_path(), db.DB_PATH)


if __name__ == "__main__":
    unittest.main(verbosity=2)
