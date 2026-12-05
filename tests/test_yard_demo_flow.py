"""
Kiểm thử luồng Demo Yard (WBS R126):
1. Luồng end-to-end: Hồ sơ container -> Gán vị trí -> Di chuyển -> Sức chứa & Cảnh báo.
2. Quy chuẩn Reefer (Y07): ngưỡng nhiệt độ, thiếu ổ cắm 3 pha, cảnh báo mismatch.
3. Rollback transaction khi gặp lỗi giữa chừng trong atomic move.
4. Concurrency / Row-level lock (SELECT ... FOR UPDATE) khi 2 luồng song song tranh chấp 1 ô bãi.
"""
import os
import sys
import unittest
from concurrent.futures import ThreadPoolExecutor

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BACKEND_DIR = os.path.join(ROOT_DIR, "backend")
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

os.environ.setdefault("SPMS_ENV", "test")

import db  # noqa: E402
from app import app  # noqa: E402
from yard_container_backend import _execute_slot_transfer  # noqa: E402


class TestYardDemoFlow(unittest.TestCase):
    def setUp(self):
        db.init_db()
        conn = db.get_db()
        cur = conn.cursor()
        cur.execute("SELECT COUNT(*) FROM spms_users;")
        if cur.fetchone()[0] == 0:
            db.seed_auth_data(conn)
        conn.close()
        self.client = app.test_client()
        self.operator_token = self._login("operator1", "Oper@123")
        self.admin_token = self._login("admin", "Admin@123")
        # Reset dữ liệu chuẩn trước mỗi test
        res = self.client.post("/api/v1/yard/reset", headers=self._headers(self.admin_token))
        self.assertEqual(res.status_code, 200)

    def _login(self, username, password):
        res = self.client.post("/api/v1/auth/login", json={"username": username, "password": password})
        return res.get_json()["data"]["access_token"]

    def _headers(self, token=None):
        t = token or self.operator_token
        return {"Authorization": f"Bearer {t}", "Content-Type": "application/json"}

    def test_01_full_yard_flow_container_assign_move_capacity_alert(self):
        # 1. Tạo hồ sơ container chưa xếp bãi (Y01)
        cno = "DEMO1260001"
        res_create = self.client.post(
            "/api/v1/yard/containers",
            json={"container_no": cno, "iso_type": "20GP", "weight_kg": 18000, "is_reefer": False},
            headers=self._headers(),
        )
        self.assertEqual(res_create.status_code, 201)
        self.assertIsNone(res_create.get_json()["data"]["slot_id"])

        # 2. Gán vị trí ban đầu (Y04/Y06) -> A-01-02-1
        res_assign = self.client.post(
            f"/api/v1/yard/containers/{cno}/assign-slot",
            json={"slot_id": "A-01-02-1", "operator": "RTG-01"},
            headers=self._headers(),
        )
        self.assertEqual(res_assign.status_code, 200)
        assign_data = res_assign.get_json()
        self.assertEqual(assign_data["new_slot_id"], "A-01-02-1")
        self.assertIn("block_capacity", assign_data)
        self.assertGreater(assign_data["block_capacity"]["occupied"], 0)

        # 3. Di chuyển nguyên tử sang ô khác -> B-01-01-1
        res_move = self.client.post(
            "/api/v1/yard/atomic-move",
            json={"container_no": cno, "target_slot_id": "B-01-01-1", "operator": "RTG-02"},
            headers=self._headers(),
        )
        self.assertEqual(res_move.status_code, 200)
        move_data = res_move.get_json()
        self.assertEqual(move_data["old_slot_id"], "A-01-02-1")
        self.assertEqual(move_data["new_slot_id"], "B-01-01-1")

        # Xác minh slot cũ đã trống, slot mới đã chiếm
        conn = db.get_db()
        cur = conn.cursor()
        cur.execute("SELECT status, container_no FROM tbl_yard_slots WHERE slot_id = ?;", ("A-01-02-1",))
        s_old = cur.fetchone()
        self.assertEqual(s_old[0], "AVAILABLE")
        self.assertIsNone(s_old[1])

        cur.execute("SELECT status, container_no FROM tbl_yard_slots WHERE slot_id = ?;", ("B-01-01-1",))
        s_new = cur.fetchone()
        self.assertEqual(s_new[0], "OCCUPIED")
        self.assertEqual(s_new[1], cno)
        conn.close()

        # 4. Kiểm tra sức chứa block API
        res_blocks = self.client.get("/api/v1/yard/blocks", headers=self._headers())
        self.assertEqual(res_blocks.status_code, 200)
        self.assertEqual(res_blocks.get_json()["total"], 3)

    def test_02_reefer_validation_and_mismatch_alert(self):
        # Nhiệt độ Reefer ngoài ngưỡng -35..+25 -> 400
        res_bad_temp = self.client.post(
            "/api/v1/yard/containers",
            json={"container_no": "REEF1260001", "is_reefer": True, "set_temp_celsius": -55.0},
            headers=self._headers(),
        )
        self.assertEqual(res_bad_temp.status_code, 400)
        self.assertEqual(res_bad_temp.get_json()["code"], "ERR_INVALID_REEFER_TEMP")

        # Chuyển container khô ở A-01-02-1 thành Reefer -> phát sinh cảnh báo ALERT_REEFER_PLUG_MISMATCH
        cno = "DRY2REEF001"
        res_c = self.client.post(
            "/api/v1/yard/containers",
            json={"container_no": cno, "iso_type": "40HC", "weight_kg": 22000, "is_reefer": False, "slot_id": "A-01-02-1"},
            headers=self._headers(),
        )
        self.assertEqual(res_c.status_code, 201)

        res_upd = self.client.put(
            f"/api/v1/yard/containers/{cno}",
            json={"is_reefer": True, "set_temp_celsius": -20.0},
            headers=self._headers(),
        )
        self.assertEqual(res_upd.status_code, 200)
        self.assertTrue(len(res_upd.get_json()["warnings"]) >= 1)

        res_alerts = self.client.get("/api/v1/yard/alerts", headers=self._headers())
        self.assertEqual(res_alerts.status_code, 200)
        codes = [a["code"] for a in res_alerts.get_json()]
        self.assertIn("ALERT_REEFER_PLUG_MISMATCH", codes)

    def test_03_atomic_move_rollback_on_mid_transaction_error(self):
        cno = "ROLL1260001"
        res_c = self.client.post(
            "/api/v1/yard/containers",
            json={"container_no": cno, "iso_type": "20GP", "weight_kg": 15000, "slot_id": "A-01-02-1"},
            headers=self._headers(),
        )
        self.assertEqual(res_c.status_code, 201)

        with app.app_context():
            resp, status = _execute_slot_transfer(cno, "B-01-01-1", "RTG-01", mode="move", simulate_failure=True)
            self.assertEqual(status, 500)
            self.assertEqual(resp.get_json()["code"], "ERR_ATOMIC_MOVE_ROLLBACK")

        # Xác minh toàn bộ trạng thái được rollback nguyên vẹn
        conn = db.get_db()
        cur = conn.cursor()
        cur.execute("SELECT slot_id FROM tbl_containers WHERE container_no = ?;", (cno,))
        self.assertEqual(cur.fetchone()[0], "A-01-02-1")

        cur.execute("SELECT status, container_no FROM tbl_yard_slots WHERE slot_id = ?;", ("A-01-02-1",))
        s1 = cur.fetchone()
        self.assertEqual(s1[0], "OCCUPIED")
        self.assertEqual(s1[1], cno)

        cur.execute("SELECT status, container_no FROM tbl_yard_slots WHERE slot_id = ?;", ("B-01-01-1",))
        s2 = cur.fetchone()
        self.assertEqual(s2[0], "AVAILABLE")
        self.assertIsNone(s2[1])
        conn.close()

    def test_04_concurrent_move_row_lock_prevents_double_booking(self):
        # Tạo 2 container ở 2 slot khác nhau, cùng di chuyển đồng thời vào B-01-02-1
        c1, c2 = "CONC1260001", "CONC1260002"
        self.assertEqual(
            self.client.post(
                "/api/v1/yard/containers",
                json={"container_no": c1, "iso_type": "20GP", "weight_kg": 15000, "slot_id": "A-01-02-1"},
                headers=self._headers(),
            ).status_code,
            201,
        )
        self.assertEqual(
            self.client.post(
                "/api/v1/yard/containers",
                json={"container_no": c2, "iso_type": "20GP", "weight_kg": 15000, "slot_id": "A-01-03-1"},
                headers=self._headers(),
            ).status_code,
            201,
        )

        target = "B-01-02-1"

        def _worker(container_no, operator_name):
            with app.app_context():
                resp, code = _execute_slot_transfer(container_no, target, operator_name, mode="move")
                return code, resp.get_json()

        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(_worker, c1, "RTG-01")
            f2 = pool.submit(_worker, c2, "RTG-02")
            r1 = f1.result()
            r2 = f2.result()

        statuses = sorted([r1[0], r2[0]])
        # Đúng 1 luồng thành công (200), 1 luồng bị từ chối xung đột/chiếm giữ (422 hoặc 409)
        self.assertEqual(statuses[0], 200)
        self.assertIn(statuses[1], (409, 422))

        # Xác minh B-01-02-1 chỉ chứa đúng 1 container và không bị mất container còn lại
        conn = db.get_db()
        cur = conn.cursor()
        cur.execute("SELECT status, container_no FROM tbl_yard_slots WHERE slot_id = ?;", (target,))
        row = cur.fetchone()
        self.assertEqual(row[0], "OCCUPIED")
        self.assertIn(row[1], (c1, c2))
        conn.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
