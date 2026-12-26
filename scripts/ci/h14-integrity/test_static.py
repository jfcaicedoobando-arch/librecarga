#!/usr/bin/env python3
"""No-database checks for the strict session observation protocol."""
import importlib.util
import json
import hashlib
from unittest.mock import patch
from pathlib import Path
import queue
import sys
import tempfile
import time
from types import SimpleNamespace
import unittest

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("h14_protocol_under_test", HERE / "concurrency.py")
m = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = m
spec.loader.exec_module(m)
ci_spec = importlib.util.spec_from_file_location("h14_ci_boundary_under_test", HERE / "ci_run.py")
ci = importlib.util.module_from_spec(ci_spec)
sys.modules[ci_spec.name] = ci
ci_spec.loader.exec_module(ci)


class NeverWrite:
    def write(self, value):
        raise AssertionError("SQL must not be sent after a terminal response")

    def flush(self):
        raise AssertionError("Terminal session must not be flushed")


class ProtocolTests(unittest.TestCase):
    def session(self, lines):
        events = []
        session = m.Session.__new__(m.Session)
        session.lab = SimpleNamespace(
            deadline=time.monotonic() + 1, failures=False,
            event=lambda kind, **data: events.append((kind, data)),
        )
        session.label = "synthetic-wire"
        session.pid = 123
        session.lines = queue.Queue()
        for line in lines:
            session.lines.put(line)
        session.busy = True
        session.pending = {"token": "reviewed", "stdout": [], "stderr": [], "error": None, "sqlstate": None}
        session.native_failed = False
        session.transport_failed = False
        session.terminal_reason = None
        session.eof_channels = set()
        session.closed = False
        session.proc = SimpleNamespace(poll=lambda: 0, stdin=NeverWrite())
        return session, events

    def test_native_error_before_marker_is_preserved_and_session_not_reused(self):
        session, _ = self.session([
            ("stderr", 'ERROR:  42703: column "fixture_typo" does not exist'),
            ("stderr", "HINT:  fixture errors are not a financial rejection"),
            ("stderr", "LOCATION:  errorMissingColumn, parse_relation.c:3665"),
            ("stdout", None), ("stderr", None),
        ])
        result = session.finish(timeout=.2)
        self.assertTrue(result["error"])
        self.assertEqual(result["sqlstate"], "42703")
        self.assertIn("HINT:  fixture errors are not a financial rejection", result["stderr"])
        with self.assertRaises(m.SessionUnavailable):
            session.start("SELECT public.eliminar_embarque_completo(NULL)")

    def test_eof_without_result_marker_fails_closed(self):
        session, events = self.session([("stdout", None), ("stderr", None)])
        with self.assertRaises(m.SessionUnavailable):
            session.finish(timeout=.2)
        self.assertTrue(session.lab.failures)
        self.assertTrue(session.transport_failed)
        self.assertIn("session_terminal", [kind for kind, _ in events])
        with self.assertRaises(m.SessionUnavailable):
            session.start("SELECT 1")

    def test_success_requires_the_matching_result_marker(self):
        session, _ = self.session([
            ("stdout", 'H14_END_other false 00000'),
            ("stdout", '{"value":true}'),
            ("stdout", 'H14_END_reviewed false 00000'),
        ])
        result = session.finish(timeout=.2)
        self.assertFalse(result["error"])
        self.assertEqual(result["sqlstate"], "00000")
        self.assertFalse(session.busy)
        self.assertIn('{"value":true}', result["stdout"])

    def test_owner_context_cannot_count_as_authenticated_probe(self):
        actual = dict(current_user="postgres", session_user="postgres", auth_uid="actor",
                      org="tenant", isolation="read committed", admin=True,
                      operador=True, super_admin=False)
        with self.assertRaises(RuntimeError):
            m.check_actor(actual, "actor", "tenant", True, True)


class CiBoundaryTests(unittest.TestCase):
    def environment(self):
        return dict(GITHUB_ACTIONS="true", ISOLATED_QA_DB="1", H14_INTEGRITY_DISPOSABLE="1",
                    GITHUB_REPOSITORY="jfcaicedoobando-arch/librecarga", GITHUB_JOB="rls-tests-result",
                    GITHUB_RUN_ID="123", H14_POSTGRES_SERVICE_ID="a" * 64, POSTGRES_IMAGE=ci.PIN)

    def test_ambient_routing_is_refused_even_with_a_valid_owned_job(self):
        ci.validate_ci_environment(self.environment())
        ci.validate_ci_environment(self.environment() | {"GITHUB_JOB": "database-full"})
        for name in ("DATABASE_URL", "SUPABASE_DB_URL", "PGHOSTADDR", "PGSERVICE", "PGSERVICEFILE", "PGOPTIONS", "PGPASSFILE"):
            with self.subTest(name=name), self.assertRaises(RuntimeError):
                ci.validate_ci_environment(self.environment() | {name: "synthetic-unapproved-route"})
        for fields in ({"DOCKER_HOST": "tcp://127.0.0.1:2375"}, {"DOCKER_CONTEXT": "unapproved-context"},
                       {"H14_POSTGRES_SERVICE_ID": "a" * 63}, {"GITHUB_REPOSITORY": "other/repository"},
                       {"GITHUB_JOB": "other-job"}):
            with self.subTest(fields=fields), self.assertRaises(RuntimeError):
                ci.validate_ci_environment(self.environment() | fields)

    def test_source_allowlist_excludes_credentials_before_blob_reads(self):
        for name in (".env", ".env.production", ".aws/credentials", "supabase/.env", "supabase/migrations/secret.sql",
                     "supabase/migrations/../../.aws/credentials", "/etc/passwd"):
            with self.subTest(name=name):
                self.assertFalse(ci.permitted_source(name))
        self.assertTrue(ci.permitted_source("supabase/schema/squash/cutoff.env"))

    def test_incomplete_case_ledger_is_saved_before_failure(self):
        row = dict(case_id="C01", expected_by_code={}, observed={}, reproduction_complete=True)
        with tempfile.TemporaryDirectory(prefix="h14-evidence-test-") as tmp:
            evidence = Path(tmp) / "partial-cases.json"
            with self.assertRaises(RuntimeError):
                ci.parse_rows("H14_RESULT " + json.dumps(row) + "\n", ["C01", "C02"], evidence)
            self.assertEqual(json.loads(evidence.read_text()), [row])

    def test_reader_budget_ledger_rejects_omission_duplicate_and_failed_result(self):
        ids = ['B01.base', 'P04.reader_budget_empty', 'P04.reader_budget_shared']
        complete = [dict(case_id=case, expected_by_code={}, observed={}, reproduction_complete=True)
                    for case in ids]
        wire = lambda rows: ''.join('H14_RESULT ' + json.dumps(row) + '\n' for row in rows)
        self.assertEqual(ci.parse_rows(wire(complete), ids), complete)
        mutations = {
            'omitted-budget': complete[:-1],
            'duplicate-budget': complete + [complete[-1]],
            'failed-budget': complete[:-1] + [complete[-1] | {'reproduction_complete': False}],
        }
        with tempfile.TemporaryDirectory(prefix='h14-budget-ledger-') as tmp:
            for name, partial in mutations.items():
                with self.subTest(name=name):
                    evidence = Path(tmp) / (name + '.json')
                    with self.assertRaises(RuntimeError):
                        ci.parse_rows(wire(partial), ids, evidence)
                    self.assertEqual(json.loads(evidence.read_text()), partial)

    def test_forward_collector_preserves_private_invoker_metadata(self):
        before = dict(oid=101, body_md5='1' * 32, owner='postgres',
                      acl=['postgres=X/postgres'], security_definer=False,
                      config=['search_path=public'], volatility='v', language='plpgsql')
        after = before | {'body_md5': ci.COLLECTOR_MD5}
        ci.check_collector_postimage(before, after, ci.COLLECTOR_MD5)
        mutations = {
            'wrong-body': {'body_md5': '2' * 32},
            'changed-identity': {'oid': 102},
            'expanded-acl': {'acl': ['postgres=X/postgres', 'authenticated=X/postgres']},
            'definer': {'security_definer': True},
            'changed-owner': {'owner': 'different-role'},
            'changed-config': {'config': ['search_path=public', 'statement_timeout=0']},
        }
        for name, fields in mutations.items():
            with self.subTest(name=name), self.assertRaises(RuntimeError):
                ci.check_collector_postimage(before, after | fields, ci.COLLECTOR_MD5)

    def test_unexpected_super_admin_cannot_mask_a_role_fixture_error(self):
        actual = dict(current_user="authenticated", session_user="postgres", auth_uid="actor",
                      org="tenant", isolation="read committed", admin=True,
                      operador=True, super_admin=True)
        with self.assertRaises(RuntimeError):
            m.check_actor(actual, "actor", "tenant", True, True)


class PostMigrateCompanionTests(unittest.TestCase):
    def test_pdf_review_keeps_both_tables_private_even_for_service_role(self):
        source = (ci.ROOT / 'supabase/tests/rls/_ci_check_librepaq_acl.sql').read_bytes()
        # Las cuatro vistas privadas se validan aparte de las tablas con RLS.
        start = source.index(b'  -- Las vistas no tienen')
        end = source.index(b'  IF EXISTS (SELECT FROM pg_proc', start)
        views = source[start:end]
        for name in (b'lp_financial_sources_before_dates', b'lp_financial_sources',
                     b'lp_paid_commissions', b'lp_commission_origins'):
            self.assertEqual(views.count(b"'" + name + b"'"), 1)
        self.assertIn(b"ARRAY['anon','authenticated','service_role']", views)
        self.assertIn(b'has_any_column_privilege', views)
        source = source[:start] + source[end:]
        self.assertEqual(hashlib.sha256(source).hexdigest(),
                         'a649886ee11e26a88c86ecfd9cae16d86eb13e246d38b680d2191a6ce79453de')
        oauth_table = b"'mcp_oauth_accesos',"
        mcp_helpers = (
            "  IF EXISTS (SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname ~ '^_mcp_'\n"
            "    AND (has_function_privilege('anon',oid,'EXECUTE') OR has_function_privilege('authenticated',oid,'EXECUTE')\n"
            "      OR has_function_privilege('service_role',oid,'EXECUTE'))) THEN\n"
            "    RAISE EXCEPTION 'Acceso directo inesperado a una función interna de MCP';\n"
            "  END IF;\n"
        ).encode()
        # El inventario sujeto a RLS y la lista privada para service_role incluyen la tabla OAuth.
        self.assertEqual(source.count(b"'mcp_solicitudes'," + oauth_table + b"'embarque_terminaciones'"), 2)
        self.assertEqual(source.count(oauth_table), 2)
        self.assertEqual(source.count(mcp_helpers), 1)
        source = source.replace(oauth_table, b'', 2).replace(mcp_helpers, b'', 1)
        tables = b"'banco_pdf_fuentes','banco_pdf_decisiones',"
        # El inventario y el grupo sin acceso directo para service_role deben coincidir.
        self.assertEqual(source.count(b"'banco_versiones'," + tables + b"'mcp_accesos'"), 2)
        self.assertEqual(hashlib.sha256(source.replace(tables, b'', 2)).hexdigest(),
                         'b4fa8f7b9749cd180debeeac2e848826aac57b2aaa79f0f46a6211bb8f528f39')

    def test_only_reviewed_acl_restorations_changed(self):
        source=(ci.ROOT/'supabase/tests/rls/_ci_post_migrate.sql').read_bytes()
        views = (
            b"REVOKE ALL ON public.lp_financial_sources_before_dates,public.lp_financial_sources,\n"
            b"  public.lp_paid_commissions,public.lp_commission_origins FROM authenticated,service_role;\n"
        )
        self.assertEqual(source.count(views), 1)
        self.assertLess(source.index(b'GRANT ALL ON ALL TABLES'), source.index(views))
        source, pgcrypto = source.split(b'\n-- La imagen PostgreSQL de CI instala')
        self.assertIn(b"AS 'SELECT public.gen_random_bytes($1)'", pgcrypto)
        self.assertIn(b'REVOKE ALL ON FUNCTION extensions.gen_random_bytes(integer) FROM PUBLIC,anon,authenticated,service_role;', pgcrypto)
        source = source.replace(views, b'', 1)
        self.assertEqual(hashlib.sha256(source).hexdigest(),
                         'a3cf8df150c834587c62f0a947db0ccb4fe907476ccc1f1df9189e8c6fbdf016')
        # 0240 conserva la revocación de service_role después del GRANT general.
        reader_delta = (
            b"  public.banco_operar(uuid,text,jsonb), public.banco_vinculos_pdf_movimiento(uuid[]),\n"
            b"  public.invoice_documentar(uuid,jsonb), public.invoice_control(uuid),\n"
        )
        reader_acl = (
            b"REVOKE EXECUTE ON FUNCTION public.banco_estado_pdf(uuid,text,jsonb), public.mcp_erp(uuid,text,jsonb),\n"
            + reader_delta +
            b"  public.embarque_terminacion(uuid,uuid,jsonb), public.embarque_margen_servicio(uuid,date,int)\n"
            b"  FROM service_role;\n"
        )
        self.assertEqual(source.count(b'public.banco_vinculos_pdf_movimiento(uuid[])'), 1)
        self.assertEqual(source.count(reader_acl), 1)
        self.assertLess(source.index(b'GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, service_role;'),
                        source.index(reader_acl))
        source = source.replace(reader_delta,
                                b"  public.banco_operar(uuid,text,jsonb), public.invoice_documentar(uuid,jsonb), public.invoice_control(uuid),\n",
                                1)
        oauth_table = b'public.mcp_oauth_accesos,'
        oauth_table_acl = (
            b"REVOKE ALL ON public.banco_estados,public.banco_versiones,public.mcp_accesos,\n"
            b"  public.mcp_solicitudes," + oauth_table +
            b"public.embarque_terminaciones,public.lp_bank_pulse FROM authenticated,service_role;\n"
        )
        mcp_helpers_acl = (
            "-- Los auxiliares MCP se invocan exclusivamente dentro de la RPC autorizada.\n"
            "REVOKE EXECUTE ON FUNCTION public._mcp_estado_bancario(public.banco_estados,public.banco_versiones,public.lp_connections),\n"
            "  public._mcp_cobertura_bancaria(uuid,jsonb), public._mcp_detalle_linea_bancaria(public.banco_evidencias),\n"
            "  public._mcp_detalle_bancario(uuid,jsonb), public._mcp_consulta_0220(uuid,jsonb),\n"
            "  public._mcp_resumen_0220(uuid,jsonb), public._mcp_resumen_vinculos(uuid,jsonb),\n"
            "  public._mcp_aplicar_0220(public.mcp_solicitudes)\n"
            "  FROM authenticated,service_role;\n"
        ).encode()
        for acl, grant in (
            (oauth_table_acl, b'GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;'),
            (mcp_helpers_acl, b'GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, service_role;'),
        ):
            self.assertEqual(source.count(acl), 1)
            self.assertLess(source.index(grant), source.index(acl))
        self.assertEqual(source.count(oauth_table), 1)
        source = source.replace(oauth_table, b'', 1).replace(mcp_helpers_acl, b'', 1)
        pdf_tables = (
            b"REVOKE ALL ON public.banco_pdf_fuentes,public.banco_pdf_decisiones FROM authenticated,service_role;\n"
        )
        pdf_functions = (
            "-- 0231. Mantener privados la versión anterior, la prevalidación y el comparador.\n"
            "REVOKE EXECUTE ON FUNCTION public.banco_estado_pdf_0230(uuid,text,jsonb),\n"
            "  public.banco_pdf_para_ia(uuid,uuid,uuid,uuid), public.banco_pdf_evaluar(public.banco_estados,int,jsonb)\n"
            "  FROM authenticated,service_role;\n"
        ).encode()
        for acl, grant in (
            (pdf_tables, b'GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;'),
            (pdf_functions, b'GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, service_role;'),
        ):
            self.assertEqual(source.count(acl), 1)
            self.assertLess(source.index(grant), source.index(acl))
            source = source.replace(acl, b'', 1)
        self.assertEqual(hashlib.sha256(source).hexdigest(),
                         'aa4997ae97b4def39d7ef884c7c9f35d41fd3525ff08c5d9e403e12f468af367')
        tables_27 = (
            "REVOKE ALL ON public.banco_estados,public.banco_versiones,public.mcp_accesos,\n"
            "  public.mcp_solicitudes,public.embarque_terminaciones,public.lp_bank_pulse FROM authenticated,service_role;\n"
        ).encode()
        functions_27 = (
            "-- 0219 a 0223. El arnés conserva el acceso por las mismas RPC y roles que las migraciones.\n"
            "REVOKE EXECUTE ON FUNCTION public.banco_pdf_validar(public.banco_estados,public.cuentas_bancarias,jsonb),\n"
            "  public.banco_pdf_proyectar(public.banco_estados,jsonb), public.banco_pdf_solape(),\n"
            "  public._mcp_perfil(uuid,uuid), public._mcp_consulta(uuid,jsonb), public._mcp_resumen(uuid,jsonb),\n"
            "  public._mcp_aplicar(public.mcp_solicitudes), public.banco_version_saldo(public.bbva_movimientos,numeric),\n"
            "  public.banco_version_linea(public.banco_evidencias,uuid),\n"
            "  public.banco_traspaso(public.banco_evidencias,text,jsonb,date), public.invoice_cobertura(uuid,uuid,date),\n"
            "  public.invoice_documentar_previo(uuid,jsonb), public._embarque_soporte(uuid,uuid,uuid)\n"
            "  FROM authenticated,service_role;\n"
            "REVOKE EXECUTE ON FUNCTION public.banco_estado_pdf(uuid,text,jsonb), public.mcp_erp(uuid,text,jsonb),\n"
            "  public.banco_operar(uuid,text,jsonb), public.invoice_documentar(uuid,jsonb), public.invoice_control(uuid),\n"
            "  public.embarque_terminacion(uuid,uuid,jsonb), public.embarque_margen_servicio(uuid,date,int)\n"
            "  FROM service_role;\n"
        ).encode()
        for acl, grant in ((tables_27, b'GRANT ALL ON ALL TABLES'), (functions_27, b'GRANT EXECUTE ON ALL FUNCTIONS')):
            self.assertEqual(source.count(acl), 1)
            self.assertLess(source.index(grant), source.index(acl))
            source = source.replace(acl, b'', 1)
        margin_delta = (
            b"-- 0031 keeps this data-by-ID helper owner-only; undo only the two grants\n"
            b"-- introduced above, then reassert the same ACL checked before the harness.\n"
            b"REVOKE EXECUTE ON FUNCTION public._cotizacion_margen_pct(uuid) FROM authenticated, service_role;\n"
            b"\\ir _ci_check_cotizacion_margen_acl.sql\n"
        )
        handover_delta = (
            "-- 0148: conservar la ACL de los auxiliares internos tras el GRANT masivo del arnés.\n"
            "REVOKE ALL ON FUNCTION public._cotizacion_tarifa_futura(uuid) FROM PUBLIC, anon, authenticated;\n"
            "REVOKE ALL ON FUNCTION public._cotizacion_handover_programado_guard() FROM PUBLIC, anon, authenticated;\n"
            "REVOKE ALL ON FUNCTION public._embarque_tarifa_aun_no_vigente_guard() FROM PUBLIC, anon, authenticated;\n"
            "REVOKE ALL ON FUNCTION public.cotizacion_avisar_handover_programado() FROM PUBLIC, anon, authenticated;\n"
        ).encode()
        almacenaje_delta = (
            "-- 0187, 0193 y 0194. Los cambios de estado pasan por RPC. Las consultas del\n"
            "-- portal y las solicitudes de salida usan exclusivamente la sesión del cliente.\n"
            "REVOKE INSERT, UPDATE, DELETE ON public.almacenaje_servicios, public.almacenaje_salidas FROM authenticated;\n"
            "REVOKE EXECUTE ON FUNCTION public.portal_almacenajes(uuid),\n"
            "  public.almacenaje_solicitar_salida(uuid, date, text, uuid) FROM service_role;\n"
        ).encode()
        # Bloques revisados del puente, en su posición respecto de los permisos masivos.
        bridge = (
            "\\ir _ci_check_librepaq_acl.sql\nSELECT pg_temp.librepaq_private_tables();\n\n-- Las funciones internas del puente no otorgaban EXECUTE ni a service_role.\n-- Conservar esa distinción antes de aplicar los permisos masivos del arnés.\nCREATE TEMP TABLE _ci_lp_functions AS\n  SELECT oid::regprocedure AS fn, has_function_privilege('service_role',oid,'EXECUTE') AS server_access\n  FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname ~ '^lp_' AND prokind='f';\n".encode(),
            "-- Reponer las ACL que se acaban de comprobar antes del GRANT general.\nREVOKE ALL ON public.lp_connections,public.lp_outbox,public.lp_history FROM authenticated;\nREVOKE ALL ON public.lp_supplier_credit_ends,public.lp_before_cancellation,public.lp_admin_alerts,public.lp_admin_log,public.lp_exception_steps FROM authenticated,service_role;\n"
            "REVOKE ALL ON public.banco_originales,public.banco_evidencias,public.banco_aplicaciones,public.banco_revision,public.invoice_expediente FROM authenticated,service_role;\n".encode(),
            "DO $lp_restore$\nDECLARE item record;\nBEGIN\n  FOR item IN SELECT fn FROM pg_temp._ci_lp_functions WHERE NOT server_access LOOP\n    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated, service_role',item.fn);\n  END LOOP;\nEND $lp_restore$;\n".encode(),
            "-- Tras el re-cierre, cada función debe conservar el permiso real de la migración.\nDO $lp_verify$\nBEGIN\n  IF EXISTS (SELECT FROM pg_temp._ci_lp_functions\n    WHERE has_function_privilege('authenticated',fn,'EXECUTE')\n       OR has_function_privilege('service_role',fn,'EXECUTE') IS DISTINCT FROM server_access) THEN\n    RAISE EXCEPTION 'CI alteró los permisos de ejecución de LibrePaq';\n  END IF;\nEND $lp_verify$;\n\n".encode(),
        )
        for block in bridge:
            self.assertEqual(source.count(block), 1)
        self.assertLess(source.index(bridge[0]), source.index(b'GRANT ALL ON ALL TABLES'))
        self.assertLess(source.index(b'GRANT ALL ON ALL TABLES'), source.index(bridge[1]))
        for block in bridge[2:]:
            self.assertLess(source.index(b'GRANT EXECUTE ON ALL FUNCTIONS'), source.index(block))
        for block in bridge:
            source = source.replace(block, b'', 1)
        grant = source.index(b'GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public')
        preimage = source
        for delta in (margin_delta, handover_delta, almacenaje_delta):
            self.assertEqual(source.count(delta), 1)
            self.assertLess(grant, source.index(delta))
            preimage = preimage.replace(delta, b'', 1)
        self.assertEqual(hashlib.sha256(preimage).hexdigest(),
                         'b0f25c1df6be1b71984433718d35cf18191ad5d719aa00f97ba47d773fe66946')
    def test_contract_includes_exact_transitive_support_and_rejects_mutation(self):
        contract,_=ci.load_contract()
        support=contract['candidate_post_migrate_support']
        self.assertEqual(contract['files'][support['path']],support['sha256'])
        actual_digest=ci.digest
        with patch.object(ci,'digest',side_effect=lambda path: '0'*64 if Path(path)==ci.ROOT/support['path'] else actual_digest(path)):
            with self.assertRaisesRegex(RuntimeError,'Runtime file changed'):
                ci.load_contract()
    def test_bridge_support_is_pinned_and_not_replayed(self):
        path = 'supabase/tests/rls/_ci_check_librepaq_acl.sql'
        contract, _ = ci.load_contract()
        self.assertNotIn(path, contract['bundle_paths'])
        self.assertFalse(ci.permitted_source(path))
        original = ci.digest
        with patch.object(ci, 'digest', side_effect=lambda p: '0'*64 if Path(p)==ci.ROOT/path else original(p)):
            with self.assertRaisesRegex(RuntimeError, 'Runtime file changed'):
                ci.load_contract()

    def test_modern_companion_is_not_replayed_on_historical_base(self):
        self.assertFalse(ci.permitted_source('supabase/tests/rls/_ci_post_migrate.sql'))
        self.assertFalse(ci.permitted_source('supabase/tests/rls/_ci_check_cotizacion_margen_acl.sql'))
        contract,_=ci.load_contract()
        self.assertNotIn(contract['candidate_post_migrate']['path'],contract['bundle_paths'])
        self.assertNotIn(contract['candidate_post_migrate_support']['path'],contract['bundle_paths'])

if __name__ == "__main__":
    unittest.main()
