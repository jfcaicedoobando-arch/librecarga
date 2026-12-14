-- Sólo para el PostgreSQL local de LibrePaq, después del recorrido en Chromium.
-- Los identificadores corresponden a los fixtures del laboratorio.
BEGIN READ ONLY;
SELECT 'organizacion',co.id,co.librecarga_enabled, count(p.id) FROM companies co LEFT JOIN polizas p ON co.id=p.company_id WHERE co.id IN ('pc_empresa_a','pc_empresa_b','pc_sin_integraciones') GROUP BY co.id ORDER BY co.id;
SELECT 'propuestas', status, count(*),count(poliza_id) FROM lc_proposals WHERE company_id='pc_empresa_a' GROUP BY status ORDER BY status;
SELECT 'aprobaciones', count(*),count(approved_by) FROM polizas WHERE company_id='pc_empresa_a' AND origin='LIBRECARGA';
SELECT 'impacto no autorizado', count(*) FROM lc_proposals e JOIN polizas p ON p.company_id=e.company_id AND (p.id=e.poliza_id OR p.system_job_key='LIBRECARGA:'||e.id::text) WHERE e.company_id='pc_empresa_a' AND e.status IN ('pending','blocked','rejected','superseded');
SELECT 'descuadradas', count(*) FROM (SELECT p.id FROM polizas p LEFT JOIN poliza_movements m ON p.id=m.poliza_id WHERE p.company_id IN ('pc_empresa_a','pc_empresa_b','pc_sin_integraciones') GROUP BY p.id HAVING count(m.id)<2 OR sum(m.cargo) IS DISTINCT FROM sum(m.abono)) as invalid;
SELECT 'extranjeras',count(*),count(distinct poliza_id), sum(round(total*tipo_cambio,2)) FROM cfdi_documents WHERE is_foreign_no_cfdi AND company_id='pc_empresa_a' AND uuid ~ '^EXT-LC-[A-F0-9]{64}$';
ROLLBACK;
