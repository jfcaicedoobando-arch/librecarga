export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      aeropuertos: {
        Row: {
          ciudad: string | null
          codigo_pais: string | null
          hub_carga: boolean
          iata: string
          icao: string | null
          nombre: string
          pais: string | null
          region: string | null
        }
        ComputedFields: never
        Insert: {
          ciudad?: string | null
          codigo_pais?: string | null
          hub_carga?: boolean
          iata: string
          icao?: string | null
          nombre: string
          pais?: string | null
          region?: string | null
        }
        Update: {
          ciudad?: string | null
          codigo_pais?: string | null
          hub_carga?: boolean
          iata?: string
          icao?: string | null
          nombre?: string
          pais?: string | null
          region?: string | null
        }
        Relationships: []
      }
      ag19_depositos: {
        Row: {
          acceso: string | null
          acuse: Json | null
          autor: string
          aviso: string | null
          clave: string
          confirmado: string | null
          creado: string
          cuenta: string
          id: string
          linea: string
          organization_id: string
          originales: NonNullable<Json>
          pedido: NonNullable<Json>
          resumen: NonNullable<Json>
          revision_fiscal: string | null
          vence: string
          _ag19_presentar: Json | null
        }
        ComputedFields: "_ag19_presentar"
        Insert: {
          acceso?: string | null
          acuse?: Json | null
          autor: string
          aviso?: string | null
          clave: string
          confirmado?: string | null
          creado?: string
          cuenta: string
          id?: string
          linea: string
          organization_id: string
          originales: NonNullable<Json>
          pedido: NonNullable<Json>
          resumen: NonNullable<Json>
          revision_fiscal?: string | null
          vence?: string
        }
        Update: {
          acceso?: string | null
          acuse?: Json | null
          autor?: string
          aviso?: string | null
          clave?: string
          confirmado?: string | null
          creado?: string
          cuenta?: string
          id?: string
          linea?: string
          organization_id?: string
          originales?: NonNullable<Json>
          pedido?: NonNullable<Json>
          resumen?: NonNullable<Json>
          revision_fiscal?: string | null
          vence?: string
        }
        Relationships: [
          {
            foreignKeyName: "ag19_depositos_acceso_fkey"
            columns: ["acceso"]
            isOneToOne: false
            referencedRelation: "mcp_accesos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ag19_depositos_cuenta_fkey"
            columns: ["cuenta"]
            isOneToOne: false
            referencedRelation: "cuentas_bancarias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ag19_depositos_linea_fkey"
            columns: ["linea"]
            isOneToOne: false
            referencedRelation: "banco_evidencias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ag19_depositos_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ag19_facturas: {
        Row: {
          autor: string
          cliente_id: string
          creado: string
          documento_id: string
          factura_id: string | null
          folio: string
          id: string
          motivo: string
          organization_id: string
          resumen: NonNullable<Json>
          uuid_cfdi: string
        }
        ComputedFields: never
        Insert: {
          autor: string
          cliente_id: string
          creado?: string
          documento_id: string
          factura_id?: string | null
          folio: string
          id?: string
          motivo: string
          organization_id: string
          resumen: NonNullable<Json>
          uuid_cfdi: string
        }
        Update: {
          autor?: string
          cliente_id?: string
          creado?: string
          documento_id?: string
          factura_id?: string | null
          folio?: string
          id?: string
          motivo?: string
          organization_id?: string
          resumen?: NonNullable<Json>
          uuid_cfdi?: string
        }
        Relationships: [
          {
            foreignKeyName: "ag19_facturas_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ag19_facturas_documento_id_fkey"
            columns: ["documento_id"]
            isOneToOne: true
            referencedRelation: "cliente_documentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ag19_facturas_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: true
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ag19_facturas_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      agente_users: {
        Row: {
          agente_id: string
          created_at: string
          id: string
          organization_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agente_id: string
          created_at?: string
          id?: string
          organization_id: string
          user_id: string
        }
        Update: {
          agente_id?: string
          created_at?: string
          id?: string
          organization_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agente_users_agente_id_fkey"
            columns: ["agente_id"]
            isOneToOne: false
            referencedRelation: "costeo_agentes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agente_users_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      agentes_aduanales: {
        Row: {
          activo: boolean
          created_at: string
          id: string
          nombre_completo: string
          organization_id: string
          patente: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          created_at?: string
          id?: string
          nombre_completo: string
          organization_id: string
          patente: string
          updated_at?: string
        }
        Update: {
          activo?: boolean
          created_at?: string
          id?: string
          nombre_completo?: string
          organization_id?: string
          patente?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "agentes_aduanales_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      alertas_sistema: {
        Row: {
          acknowledged_at: string | null
          acknowledged_by: string | null
          created_at: string
          dedupe_key: string | null
          id: string
          message: string
          payload: Json | null
          severity: string
          source: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          created_at?: string
          dedupe_key?: string | null
          id?: string
          message: string
          payload?: Json | null
          severity?: string
          source: string
        }
        Update: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          created_at?: string
          dedupe_key?: string | null
          id?: string
          message?: string
          payload?: Json | null
          severity?: string
          source?: string
        }
        Relationships: []
      }
      almacenaje_salidas: {
        Row: {
          cliente_id: string
          comentario: string | null
          created_at: string
          estado: string
          fecha_solicitada: string
          id: string
          motivo_rechazo: string | null
          organization_id: string
          request_id: string
          resuelto_at: string | null
          resuelto_por: string | null
          servicio_id: string
          solicitado_at: string
          solicitado_por: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cliente_id: string
          comentario?: string | null
          created_at?: string
          estado?: string
          fecha_solicitada: string
          id?: string
          motivo_rechazo?: string | null
          organization_id: string
          request_id: string
          resuelto_at?: string | null
          resuelto_por?: string | null
          servicio_id: string
          solicitado_at?: string
          solicitado_por: string
          updated_at?: string
        }
        Update: {
          cliente_id?: string
          comentario?: string | null
          created_at?: string
          estado?: string
          fecha_solicitada?: string
          id?: string
          motivo_rechazo?: string | null
          organization_id?: string
          request_id?: string
          resuelto_at?: string | null
          resuelto_por?: string | null
          servicio_id?: string
          solicitado_at?: string
          solicitado_por?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "almacenaje_salidas_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "almacenaje_salidas_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "almacenaje_salidas_servicio_id_fkey"
            columns: ["servicio_id"]
            isOneToOne: false
            referencedRelation: "almacenaje_servicios"
            referencedColumns: ["id"]
          },
        ]
      }
      almacenaje_servicios: {
        Row: {
          cantidad_unidades: number
          cargos_confirmados_at: string | null
          cargos_confirmados_por: string | null
          cargos_request_id: string | null
          cotizacion_id: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          embarque_id: string | null
          fecha_ingreso_estimada: string | null
          fecha_ingreso_real: string | null
          fecha_salida_estimada: string | null
          fecha_salida_real: string | null
          id: string
          ingreso_request_id: string | null
          minimo: number
          notas: string | null
          organization_id: string
          periodicidad: string
          proveedor_id: string | null
          solicitud_pricing_id: string | null
          tarifa_id: string | null
          unidad_cobro: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cantidad_unidades?: number
          cargos_confirmados_at?: string | null
          cargos_confirmados_por?: string | null
          cargos_request_id?: string | null
          cotizacion_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          embarque_id?: string | null
          fecha_ingreso_estimada?: string | null
          fecha_ingreso_real?: string | null
          fecha_salida_estimada?: string | null
          fecha_salida_real?: string | null
          id?: string
          ingreso_request_id?: string | null
          minimo?: number
          notas?: string | null
          organization_id: string
          periodicidad?: string
          proveedor_id?: string | null
          solicitud_pricing_id?: string | null
          tarifa_id?: string | null
          unidad_cobro?: string
          updated_at?: string
        }
        Update: {
          cantidad_unidades?: number
          cargos_confirmados_at?: string | null
          cargos_confirmados_por?: string | null
          cargos_request_id?: string | null
          cotizacion_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          embarque_id?: string | null
          fecha_ingreso_estimada?: string | null
          fecha_ingreso_real?: string | null
          fecha_salida_estimada?: string | null
          fecha_salida_real?: string | null
          id?: string
          ingreso_request_id?: string | null
          minimo?: number
          notas?: string | null
          organization_id?: string
          periodicidad?: string
          proveedor_id?: string | null
          solicitud_pricing_id?: string | null
          tarifa_id?: string | null
          unidad_cobro?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "almacenaje_servicios_cotizacion_id_fkey"
            columns: ["cotizacion_id"]
            isOneToOne: false
            referencedRelation: "cotizaciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "almacenaje_servicios_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "almacenaje_servicios_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "almacenaje_servicios_proveedor_id_fkey"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "almacenaje_servicios_solicitud_pricing_id_fkey"
            columns: ["solicitud_pricing_id"]
            isOneToOne: false
            referencedRelation: "crm_solicitudes_pricing"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "almacenaje_servicios_tarifa_id_fkey"
            columns: ["tarifa_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "almacenaje_servicios_tarifa_id_fkey"
            columns: ["tarifa_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas_vigentes_v"
            referencedColumns: ["id"]
          },
        ]
      }
      anticipos_aplicaciones: {
        Row: {
          anticipo_id: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          fecha_aplicacion: string
          id: string
          moneda_aplicada: Database["public"]["Enums"]["moneda"]
          monto_aplicado: number
          organization_id: string
          pago_proveedor_id: string
          proveedor_factura_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          anticipo_id: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          fecha_aplicacion?: string
          id?: string
          moneda_aplicada: Database["public"]["Enums"]["moneda"]
          monto_aplicado: number
          organization_id: string
          pago_proveedor_id: string
          proveedor_factura_id: string
          updated_at?: string
        }
        Update: {
          anticipo_id?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          fecha_aplicacion?: string
          id?: string
          moneda_aplicada?: Database["public"]["Enums"]["moneda"]
          monto_aplicado?: number
          organization_id?: string
          pago_proveedor_id?: string
          proveedor_factura_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "anticipos_aplicaciones_anticipo_id_fkey"
            columns: ["anticipo_id"]
            isOneToOne: false
            referencedRelation: "anticipos_proveedor"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anticipos_aplicaciones_pago_proveedor_id_fkey"
            columns: ["pago_proveedor_id"]
            isOneToOne: false
            referencedRelation: "pagos_proveedor"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anticipos_aplicaciones_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "cxp_alertas_vencimiento"
            referencedColumns: ["proveedor_factura_id"]
          },
          {
            foreignKeyName: "anticipos_aplicaciones_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "proveedor_facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anticipos_aplicaciones_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "v_proveedor_facturas_saldo"
            referencedColumns: ["proveedor_factura_id"]
          },
        ]
      }
      anticipos_proveedor: {
        Row: {
          created_at: string
          created_by: string | null
          cuenta_bancaria_id: string | null
          deleted_at: string | null
          deleted_by: string | null
          devuelto_at: string | null
          devuelto_by: string | null
          embarque_id: string | null
          estado: string
          fecha_anticipo: string
          fecha_devolucion: string | null
          id: string
          medio_devolucion: string | null
          metodo_pago: string | null
          moneda: Database["public"]["Enums"]["moneda"]
          monto: number
          monto_devuelto: number | null
          motivo_cancelacion: string | null
          motivo_devolucion: string | null
          notas: string | null
          organization_id: string
          proveedor_id: string
          referencia: string | null
          referencia_devolucion: string | null
          saldo_disponible: number
          tipo_cambio_usd: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          cuenta_bancaria_id?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          devuelto_at?: string | null
          devuelto_by?: string | null
          embarque_id?: string | null
          estado?: string
          fecha_anticipo?: string
          fecha_devolucion?: string | null
          id?: string
          medio_devolucion?: string | null
          metodo_pago?: string | null
          moneda?: Database["public"]["Enums"]["moneda"]
          monto: number
          monto_devuelto?: number | null
          motivo_cancelacion?: string | null
          motivo_devolucion?: string | null
          notas?: string | null
          organization_id: string
          proveedor_id: string
          referencia?: string | null
          referencia_devolucion?: string | null
          saldo_disponible: number
          tipo_cambio_usd?: number | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          cuenta_bancaria_id?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          devuelto_at?: string | null
          devuelto_by?: string | null
          embarque_id?: string | null
          estado?: string
          fecha_anticipo?: string
          fecha_devolucion?: string | null
          id?: string
          medio_devolucion?: string | null
          metodo_pago?: string | null
          moneda?: Database["public"]["Enums"]["moneda"]
          monto?: number
          monto_devuelto?: number | null
          motivo_cancelacion?: string | null
          motivo_devolucion?: string | null
          notas?: string | null
          organization_id?: string
          proveedor_id?: string
          referencia?: string | null
          referencia_devolucion?: string | null
          saldo_disponible?: number
          tipo_cambio_usd?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "anticipos_proveedor_cuenta_bancaria_id_fkey"
            columns: ["cuenta_bancaria_id"]
            isOneToOne: false
            referencedRelation: "cuentas_bancarias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anticipos_proveedor_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "anticipos_proveedor_proveedor_id_fkey"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
        ]
      }
      app_logs: {
        Row: {
          fn: string
          id: string
          latency_ms: number | null
          level: string
          msg: string
          organization_id: string | null
          payload: Json | null
          request_id: string | null
          status_code: number | null
          ts: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          fn: string
          id?: string
          latency_ms?: number | null
          level: string
          msg: string
          organization_id?: string | null
          payload?: Json | null
          request_id?: string | null
          status_code?: number | null
          ts?: string
          user_id?: string | null
        }
        Update: {
          fn?: string
          id?: string
          latency_ms?: number | null
          level?: string
          msg?: string
          organization_id?: string | null
          payload?: Json | null
          request_id?: string | null
          status_code?: number | null
          ts?: string
          user_id?: string | null
        }
        Relationships: []
      }
      auditoria_comentarios: {
        Row: {
          autor_email: string
          autor_id: string
          contenido: string
          created_at: string
          id: string
          organization_id: string
          revision_id: string
        }
        ComputedFields: never
        Insert: {
          autor_email?: string
          autor_id: string
          contenido: string
          created_at?: string
          id?: string
          organization_id?: string
          revision_id: string
        }
        Update: {
          autor_email?: string
          autor_id?: string
          contenido?: string
          created_at?: string
          id?: string
          organization_id?: string
          revision_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "auditoria_comentarios_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "auditoria_comentarios_revision_id_fkey"
            columns: ["revision_id"]
            isOneToOne: false
            referencedRelation: "auditoria_revisiones"
            referencedColumns: ["id"]
          },
        ]
      }
      auditoria_revisiones: {
        Row: {
          accion_tomada: string | null
          asignado_at: string | null
          asignado_por: string | null
          asignado_por_email: string
          created_at: string
          detalle: string
          detalle_hash: string
          embarque_id: string
          estado_revision: Database["public"]["Enums"]["estado_hallazgo_revision"]
          fecha_limite: string | null
          id: string
          organization_id: string
          regla: string
          responsable_email: string
          responsable_id: string | null
          revisado_at: string | null
          revisado_por: string | null
          revisado_por_email: string | null
          snooze_motivo: string | null
          snoozed_until: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accion_tomada?: string | null
          asignado_at?: string | null
          asignado_por?: string | null
          asignado_por_email?: string
          created_at?: string
          detalle?: string
          detalle_hash: string
          embarque_id: string
          estado_revision?: Database["public"]["Enums"]["estado_hallazgo_revision"]
          fecha_limite?: string | null
          id?: string
          organization_id?: string
          regla: string
          responsable_email?: string
          responsable_id?: string | null
          revisado_at?: string | null
          revisado_por?: string | null
          revisado_por_email?: string | null
          snooze_motivo?: string | null
          snoozed_until?: string | null
          updated_at?: string
        }
        Update: {
          accion_tomada?: string | null
          asignado_at?: string | null
          asignado_por?: string | null
          asignado_por_email?: string
          created_at?: string
          detalle?: string
          detalle_hash?: string
          embarque_id?: string
          estado_revision?: Database["public"]["Enums"]["estado_hallazgo_revision"]
          fecha_limite?: string | null
          id?: string
          organization_id?: string
          regla?: string
          responsable_email?: string
          responsable_id?: string | null
          revisado_at?: string | null
          revisado_por?: string | null
          revisado_por_email?: string | null
          snooze_motivo?: string | null
          snoozed_until?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "auditoria_revisiones_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "auditoria_revisiones_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      auditoria_snapshots: {
        Row: {
          altos: number
          created_at: string
          criticos: number
          fecha: string
          id: string
          medios: number
          organization_id: string
          por_regla: NonNullable<Json>
          score: number
          total_hallazgos: number
          total_pendientes: number
        }
        ComputedFields: never
        Insert: {
          altos?: number
          created_at?: string
          criticos?: number
          fecha?: string
          id?: string
          medios?: number
          organization_id: string
          por_regla?: NonNullable<Json>
          score?: number
          total_hallazgos?: number
          total_pendientes?: number
        }
        Update: {
          altos?: number
          created_at?: string
          criticos?: number
          fecha?: string
          id?: string
          medios?: number
          organization_id?: string
          por_regla?: NonNullable<Json>
          score?: number
          total_hallazgos?: number
          total_pendientes?: number
        }
        Relationships: []
      }
      banco_aplicaciones: {
        Row: {
          autor: string
          creado: string
          evidencia_id: string
          id: string
          importe: number
          motivo: string
          movimiento_id: string
          reverso: string | null
          solicitud: string
        }
        ComputedFields: never
        Insert: {
          autor: string
          creado?: string
          evidencia_id: string
          id?: string
          importe: number
          motivo: string
          movimiento_id: string
          reverso?: string | null
          solicitud: string
        }
        Update: {
          autor?: string
          creado?: string
          evidencia_id?: string
          id?: string
          importe?: number
          motivo?: string
          movimiento_id?: string
          reverso?: string | null
          solicitud?: string
        }
        Relationships: [
          {
            foreignKeyName: "banco_aplicaciones_evidencia_id_fkey"
            columns: ["evidencia_id"]
            isOneToOne: false
            referencedRelation: "banco_evidencias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "banco_aplicaciones_movimiento_id_fkey"
            columns: ["movimiento_id"]
            isOneToOne: false
            referencedRelation: "bbva_movimientos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "banco_aplicaciones_reverso_fkey"
            columns: ["reverso"]
            isOneToOne: true
            referencedRelation: "banco_aplicaciones"
            referencedColumns: ["id"]
          },
        ]
      }
      banco_correcciones_lote: {
        Row: {
          autor: string
          creado: string
          diferencia: number
          factura_id: string
          intento: NonNullable<Json>
          linea: string
          motivo: string
          movimiento: string
          organization_id: string
          originales: NonNullable<Json>
          resumen: NonNullable<Json>
          solicitud: string
          transaccion: unknown
          tratamiento: string
        }
        ComputedFields: never
        Insert: {
          autor: string
          creado?: string
          diferencia: number
          factura_id: string
          intento: NonNullable<Json>
          linea: string
          motivo: string
          movimiento: string
          organization_id: string
          originales: NonNullable<Json>
          resumen: NonNullable<Json>
          solicitud: string
          transaccion?: unknown
          tratamiento: string
        }
        Update: {
          autor?: string
          creado?: string
          diferencia?: number
          factura_id?: string
          intento?: NonNullable<Json>
          linea?: string
          motivo?: string
          movimiento?: string
          organization_id?: string
          originales?: NonNullable<Json>
          resumen?: NonNullable<Json>
          solicitud?: string
          transaccion?: unknown
          tratamiento?: string
        }
        Relationships: []
      }
      banco_estados: {
        Row: {
          cuenta_id: string
          desde: string
          destino: string
          digest: string
          disponible: string
          enlace: string
          entregada: number
          hasta: string
          id: string
          moneda: string
          motivo: string | null
          motivo_retiro: string | null
          organization_id: string
          reserva: string | null
          rfc: string
          version: number
        }
        ComputedFields: never
        Insert: {
          cuenta_id: string
          desde: string
          destino: string
          digest: string
          disponible?: string
          enlace: string
          entregada?: number
          hasta: string
          id?: string
          moneda: string
          motivo?: string | null
          motivo_retiro?: string | null
          organization_id: string
          reserva?: string | null
          rfc: string
          version?: number
        }
        Update: {
          cuenta_id?: string
          desde?: string
          destino?: string
          digest?: string
          disponible?: string
          enlace?: string
          entregada?: number
          hasta?: string
          id?: string
          moneda?: string
          motivo?: string | null
          motivo_retiro?: string | null
          organization_id?: string
          reserva?: string | null
          rfc?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "banco_estados_cuenta_id_digest_fkey"
            columns: ["cuenta_id", "digest"]
            isOneToOne: false
            referencedRelation: "banco_originales"
            referencedColumns: ["cuenta_id", "digest"]
          },
          {
            foreignKeyName: "banco_estados_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      banco_evidencias: {
        Row: {
          archivo: string
          autor: string
          concepto: string
          creado: string
          cuenta_id: string
          fecha: string
          huella: string
          id: string
          importe: number
          moneda: string
          ocurrencia: number
          organization_id: string
          origen: string
          referencia: string
          saldo: number | null
          _fx_concepto_bbva: string[] | null
          _fx_extremo: Json | null
          _fx_par: Json | null
          _mcp_detalle_linea_bancaria: Json | null
        }
        ComputedFields:
          | "_fx_concepto_bbva"
          | "_fx_extremo"
          | "_fx_par"
          | "_mcp_detalle_linea_bancaria"
        Insert: {
          archivo: string
          autor: string
          concepto: string
          creado?: string
          cuenta_id: string
          fecha: string
          huella: string
          id?: string
          importe: number
          moneda: string
          ocurrencia: number
          organization_id: string
          origen: string
          referencia: string
          saldo?: number | null
        }
        Update: {
          archivo?: string
          autor?: string
          concepto?: string
          creado?: string
          cuenta_id?: string
          fecha?: string
          huella?: string
          id?: string
          importe?: number
          moneda?: string
          ocurrencia?: number
          organization_id?: string
          origen?: string
          referencia?: string
          saldo?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "banco_evidencias_cuenta_id_fkey"
            columns: ["cuenta_id"]
            isOneToOne: false
            referencedRelation: "cuentas_bancarias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "banco_evidencias_cuenta_id_origen_fkey"
            columns: ["cuenta_id", "origen"]
            isOneToOne: false
            referencedRelation: "banco_originales"
            referencedColumns: ["cuenta_id", "digest"]
          },
          {
            foreignKeyName: "banco_evidencias_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      banco_expedientes_cobro: {
        Row: {
          autor: string
          contenido: string
          creado: string
          cuenta_id: string
          desglose: NonNullable<Json>
          estado_id: string
          huella: string
          id: string
          linea: string
          motivo: string
          organization_id: string
          partidas: NonNullable<Json>
          referencia: string
          version: number
        }
        ComputedFields: never
        Insert: {
          autor: string
          contenido: string
          creado?: string
          cuenta_id: string
          desglose: NonNullable<Json>
          estado_id: string
          huella: string
          id?: string
          linea: string
          motivo: string
          organization_id: string
          partidas: NonNullable<Json>
          referencia: string
          version: number
        }
        Update: {
          autor?: string
          contenido?: string
          creado?: string
          cuenta_id?: string
          desglose?: NonNullable<Json>
          estado_id?: string
          huella?: string
          id?: string
          linea?: string
          motivo?: string
          organization_id?: string
          partidas?: NonNullable<Json>
          referencia?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "banco_expedientes_cobro_cuenta_id_fkey"
            columns: ["cuenta_id"]
            isOneToOne: false
            referencedRelation: "cuentas_bancarias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "banco_expedientes_cobro_estado_id_version_fkey"
            columns: ["estado_id", "version"]
            isOneToOne: false
            referencedRelation: "banco_versiones"
            referencedColumns: ["estado_id", "version"]
          },
          {
            foreignKeyName: "banco_expedientes_cobro_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      banco_originales: {
        Row: {
          archivo: string
          autor: string
          contenido: string
          creado: string
          cuenta_id: string
          digest: string
        }
        ComputedFields: never
        Insert: {
          archivo: string
          autor: string
          contenido: string
          creado?: string
          cuenta_id: string
          digest: string
        }
        Update: {
          archivo?: string
          autor?: string
          contenido?: string
          creado?: string
          cuenta_id?: string
          digest?: string
        }
        Relationships: [
          {
            foreignKeyName: "banco_originales_cuenta_id_fkey"
            columns: ["cuenta_id"]
            isOneToOne: false
            referencedRelation: "cuentas_bancarias"
            referencedColumns: ["id"]
          },
        ]
      }
      banco_pdf_decisiones: {
        Row: {
          autor: string
          confirmada: boolean
          creado: string
          estado_id: string
          evaluacion: NonNullable<Json>
          excepcion: boolean
          motivo: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          autor: string
          confirmada: boolean
          creado?: string
          estado_id: string
          evaluacion: NonNullable<Json>
          excepcion: boolean
          motivo?: string | null
          version: number
        }
        Update: {
          autor?: string
          confirmada?: boolean
          creado?: string
          estado_id?: string
          evaluacion?: NonNullable<Json>
          excepcion?: boolean
          motivo?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "banco_pdf_decisiones_estado_id_version_fkey"
            columns: ["estado_id", "version"]
            isOneToOne: true
            referencedRelation: "banco_versiones"
            referencedColumns: ["estado_id", "version"]
          },
        ]
      }
      banco_pdf_fuentes: {
        Row: {
          autor: string
          creado: string
          digest: string
          estado_id: string
          informe: NonNullable<Json>
          lectura: NonNullable<Json>
          modelo_reportado: boolean
        }
        ComputedFields: never
        Insert: {
          autor: string
          creado?: string
          digest: string
          estado_id: string
          informe: NonNullable<Json>
          lectura: NonNullable<Json>
          modelo_reportado: boolean
        }
        Update: {
          autor?: string
          creado?: string
          digest?: string
          estado_id?: string
          informe?: NonNullable<Json>
          lectura?: NonNullable<Json>
          modelo_reportado?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "banco_pdf_fuentes_estado_id_fkey"
            columns: ["estado_id"]
            isOneToOne: true
            referencedRelation: "banco_estados"
            referencedColumns: ["id"]
          },
        ]
      }
      banco_revision: {
        Row: {
          aclaracion: boolean
          autor: string
          contraparte: string | null
          creado: string
          detalle: string
          evidencia_id: string
          historica: boolean
          id: number
          naturaleza: string
          soporte: string
          tipo_cambio: number | null
        }
        ComputedFields: never
        Insert: {
          aclaracion: boolean
          autor: string
          contraparte?: string | null
          creado?: string
          detalle: string
          evidencia_id: string
          historica?: boolean
          id?: never
          naturaleza: string
          soporte: string
          tipo_cambio?: number | null
        }
        Update: {
          aclaracion?: boolean
          autor?: string
          contraparte?: string | null
          creado?: string
          detalle?: string
          evidencia_id?: string
          historica?: boolean
          id?: never
          naturaleza?: string
          soporte?: string
          tipo_cambio?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "banco_revision_contraparte_fkey"
            columns: ["contraparte"]
            isOneToOne: false
            referencedRelation: "banco_evidencias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "banco_revision_evidencia_id_fkey"
            columns: ["evidencia_id"]
            isOneToOne: false
            referencedRelation: "banco_evidencias"
            referencedColumns: ["id"]
          },
        ]
      }
      banco_versiones: {
        Row: {
          acuse: string | null
          autor: string
          creado: string
          estado: string
          estado_id: string
          lectura: Json | null
          origen: string
          version: number
        }
        ComputedFields: never
        Insert: {
          acuse?: string | null
          autor: string
          creado?: string
          estado: string
          estado_id: string
          lectura?: Json | null
          origen: string
          version: number
        }
        Update: {
          acuse?: string | null
          autor?: string
          creado?: string
          estado?: string
          estado_id?: string
          lectura?: Json | null
          origen?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "banco_versiones_estado_id_fkey"
            columns: ["estado_id"]
            isOneToOne: false
            referencedRelation: "banco_estados"
            referencedColumns: ["id"]
          },
        ]
      }
      bbva_movimientos: {
        Row: {
          abono: number
          anticipo_proveedor_id: string | null
          cargo: number
          concepto: string
          conciliado_at: string | null
          conciliado_por: string | null
          cuenta_bancaria_id: string
          deleted_at: string | null
          deleted_by: string | null
          estado_conciliacion: Database["public"]["Enums"]["estado_conciliacion"]
          fecha: string
          hash_dedupe: string
          id: string
          importado_en: string
          importado_por: string | null
          motivo_ignorar: string
          organization_id: string
          origen: string
          pago_factura_id: string | null
          pago_factura_lote_id: string | null
          pago_proveedor_id: string | null
          pago_proveedor_lote_id: string | null
          referencia: string
          saldo: number | null
          traspaso_id: string | null
          _banco_reintegro_conciliado: boolean | null
        }
        ComputedFields: "_banco_reintegro_conciliado"
        Insert: {
          abono?: number
          anticipo_proveedor_id?: string | null
          cargo?: number
          concepto?: string
          conciliado_at?: string | null
          conciliado_por?: string | null
          cuenta_bancaria_id: string
          deleted_at?: string | null
          deleted_by?: string | null
          estado_conciliacion?: Database["public"]["Enums"]["estado_conciliacion"]
          fecha: string
          hash_dedupe: string
          id?: string
          importado_en?: string
          importado_por?: string | null
          motivo_ignorar?: string
          organization_id?: string
          origen?: string
          pago_factura_id?: string | null
          pago_factura_lote_id?: string | null
          pago_proveedor_id?: string | null
          pago_proveedor_lote_id?: string | null
          referencia?: string
          saldo?: number | null
          traspaso_id?: string | null
        }
        Update: {
          abono?: number
          anticipo_proveedor_id?: string | null
          cargo?: number
          concepto?: string
          conciliado_at?: string | null
          conciliado_por?: string | null
          cuenta_bancaria_id?: string
          deleted_at?: string | null
          deleted_by?: string | null
          estado_conciliacion?: Database["public"]["Enums"]["estado_conciliacion"]
          fecha?: string
          hash_dedupe?: string
          id?: string
          importado_en?: string
          importado_por?: string | null
          motivo_ignorar?: string
          organization_id?: string
          origen?: string
          pago_factura_id?: string | null
          pago_factura_lote_id?: string | null
          pago_proveedor_id?: string | null
          pago_proveedor_lote_id?: string | null
          referencia?: string
          saldo?: number | null
          traspaso_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bbva_movimientos_anticipo_proveedor_id_fkey"
            columns: ["anticipo_proveedor_id"]
            isOneToOne: false
            referencedRelation: "anticipos_proveedor"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bbva_movimientos_cuenta_bancaria_id_fkey"
            columns: ["cuenta_bancaria_id"]
            isOneToOne: false
            referencedRelation: "cuentas_bancarias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bbva_movimientos_pago_factura_lote_id_fkey"
            columns: ["pago_factura_lote_id"]
            isOneToOne: false
            referencedRelation: "pagos_factura_lote"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bbva_movimientos_pago_proveedor_id_fkey"
            columns: ["pago_proveedor_id"]
            isOneToOne: false
            referencedRelation: "pagos_proveedor"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bbva_movimientos_pago_proveedor_lote_id_fkey"
            columns: ["pago_proveedor_lote_id"]
            isOneToOne: false
            referencedRelation: "pagos_proveedor_lote"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bbva_movimientos_traspaso_id_fkey"
            columns: ["traspaso_id"]
            isOneToOne: false
            referencedRelation: "traspasos_bancarios"
            referencedColumns: ["id"]
          },
        ]
      }
      bitacora_actividad: {
        Row: {
          accion: string
          created_at: string
          detalles: Json | null
          entidad_id: string | null
          entidad_nombre: string | null
          fuente_evento: string | null
          id: string
          modulo: string
          organization_id: string | null
          usuario_email: string
          usuario_id: string | null
        }
        ComputedFields: never
        Insert: {
          accion: string
          created_at?: string
          detalles?: Json | null
          entidad_id?: string | null
          entidad_nombre?: string | null
          fuente_evento?: string | null
          id?: string
          modulo: string
          organization_id?: string | null
          usuario_email?: string
          usuario_id?: string | null
        }
        Update: {
          accion?: string
          created_at?: string
          detalles?: Json | null
          entidad_id?: string | null
          entidad_nombre?: string | null
          fuente_evento?: string | null
          id?: string
          modulo?: string
          organization_id?: string | null
          usuario_email?: string
          usuario_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bitacora_actividad_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      catalogo_claves_sat: {
        Row: {
          activo: boolean
          clave_sat: string
          clave_unidad_sat: string
          created_at: string
          id: string
          nombre_unidad: string | null
          notas: string | null
          organization_id: string
          patron: string
          prioridad: number
          tasa_iva_default: number | null
          tipo_iva: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          clave_sat: string
          clave_unidad_sat?: string
          created_at?: string
          id?: string
          nombre_unidad?: string | null
          notas?: string | null
          organization_id: string
          patron: string
          prioridad?: number
          tasa_iva_default?: number | null
          tipo_iva?: string
          updated_at?: string
        }
        Update: {
          activo?: boolean
          clave_sat?: string
          clave_unidad_sat?: string
          created_at?: string
          id?: string
          nombre_unidad?: string | null
          notas?: string | null
          organization_id?: string
          patron?: string
          prioridad?: number
          tasa_iva_default?: number | null
          tipo_iva?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "catalogo_claves_sat_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      catalogo_org_desactivado: {
        Row: {
          catalogo: string
          created_at: string
          created_by: string | null
          item_id: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          catalogo: string
          created_at?: string
          created_by?: string | null
          item_id: string
          organization_id?: string
        }
        Update: {
          catalogo?: string
          created_at?: string
          created_by?: string | null
          item_id?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "catalogo_org_desactivado_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      cierre_embarque_log: {
        Row: {
          accion: string
          created_at: string
          embarque_id: string
          id: string
          motivo: string | null
          organization_id: string | null
          snapshot: Json | null
          usuario_id: string | null
        }
        ComputedFields: never
        Insert: {
          accion: string
          created_at?: string
          embarque_id: string
          id?: string
          motivo?: string | null
          organization_id?: string | null
          snapshot?: Json | null
          usuario_id?: string | null
        }
        Update: {
          accion?: string
          created_at?: string
          embarque_id?: string
          id?: string
          motivo?: string | null
          organization_id?: string | null
          snapshot?: Json | null
          usuario_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cierre_embarque_log_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
        ]
      }
      client_users: {
        Row: {
          cliente_id: string
          created_at: string | null
          id: string
          organization_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cliente_id: string
          created_at?: string | null
          id?: string
          organization_id: string
          user_id: string
        }
        Update: {
          cliente_id?: string
          created_at?: string | null
          id?: string
          organization_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_users_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_users_cliente_org_fkey"
            columns: ["cliente_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "client_users_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      cliente_documentos: {
        Row: {
          archivo: string
          cliente_id: string
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          fecha_documento: string | null
          fecha_vencimiento: string | null
          id: string
          mime_type: string | null
          nombre: string
          notas: string | null
          organization_id: string
          tamano_bytes: number | null
          tipo: string
          updated_at: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          archivo: string
          cliente_id: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          fecha_documento?: string | null
          fecha_vencimiento?: string | null
          id?: string
          mime_type?: string | null
          nombre: string
          notas?: string | null
          organization_id: string
          tamano_bytes?: number | null
          tipo: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Update: {
          archivo?: string
          cliente_id?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          fecha_documento?: string | null
          fecha_vencimiento?: string | null
          id?: string
          mime_type?: string | null
          nombre?: string
          notas?: string | null
          organization_id?: string
          tamano_bytes?: number | null
          tipo?: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cliente_documentos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cliente_documentos_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      clientes: {
        Row: {
          ciudad: string
          codigo_postal: string | null
          contacto: string
          coordinador_logistico_id: string | null
          cp: string
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          dias_credito: number | null
          direccion: string
          email: string
          email_cc_default: string[] | null
          email_destinatarios_default: string[] | null
          estado: string
          forma_pago_default: string | null
          id: string
          limite_credito_mxn: number | null
          metodo_pago_default: string | null
          nombre: string
          organization_id: string
          regimen_fiscal: string | null
          requiere_autorizacion_cotizacion: boolean
          requiere_autorizacion_proforma: boolean
          rfc: string
          sin_comision: boolean
          telefono: string
          tipo_cliente: string
          updated_at: string
          uso_cfdi_default: string | null
        }
        ComputedFields: never
        Insert: {
          ciudad?: string
          codigo_postal?: string | null
          contacto?: string
          coordinador_logistico_id?: string | null
          cp?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          dias_credito?: number | null
          direccion?: string
          email?: string
          email_cc_default?: string[] | null
          email_destinatarios_default?: string[] | null
          estado?: string
          forma_pago_default?: string | null
          id?: string
          limite_credito_mxn?: number | null
          metodo_pago_default?: string | null
          nombre: string
          organization_id?: string
          regimen_fiscal?: string | null
          requiere_autorizacion_cotizacion?: boolean
          requiere_autorizacion_proforma?: boolean
          rfc?: string
          sin_comision?: boolean
          telefono?: string
          tipo_cliente?: string
          updated_at?: string
          uso_cfdi_default?: string | null
        }
        Update: {
          ciudad?: string
          codigo_postal?: string | null
          contacto?: string
          coordinador_logistico_id?: string | null
          cp?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          dias_credito?: number | null
          direccion?: string
          email?: string
          email_cc_default?: string[] | null
          email_destinatarios_default?: string[] | null
          estado?: string
          forma_pago_default?: string | null
          id?: string
          limite_credito_mxn?: number | null
          metodo_pago_default?: string | null
          nombre?: string
          organization_id?: string
          regimen_fiscal?: string | null
          requiere_autorizacion_cotizacion?: boolean
          requiere_autorizacion_proforma?: boolean
          rfc?: string
          sin_comision?: boolean
          telefono?: string
          tipo_cliente?: string
          updated_at?: string
          uso_cfdi_default?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clientes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      cobranza_seguimiento: {
        Row: {
          comentario: string | null
          created_at: string
          factura_id: string
          fecha: string
          fecha_promesa: string | null
          id: string
          monto_promesa: number | null
          organization_id: string
          tipo: string
          updated_at: string
          usuario_id: string | null
        }
        ComputedFields: never
        Insert: {
          comentario?: string | null
          created_at?: string
          factura_id: string
          fecha?: string
          fecha_promesa?: string | null
          id?: string
          monto_promesa?: number | null
          organization_id: string
          tipo: string
          updated_at?: string
          usuario_id?: string | null
        }
        Update: {
          comentario?: string | null
          created_at?: string
          factura_id?: string
          fecha?: string
          fecha_promesa?: string | null
          id?: string
          monto_promesa?: number | null
          organization_id?: string
          tipo?: string
          updated_at?: string
          usuario_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cobranza_seguimiento_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cobranza_seguimiento_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      comisiones_broker: {
        Row: {
          broker_id: string
          comision_devengada_id: string
          comision_mxn: number
          created_at: string
          desglose: Json | null
          embarque_id: string | null
          estado: Database["public"]["Enums"]["estado_comision"]
          factura_id: string
          id: string
          liquidacion_id: string | null
          organization_id: string
          pago_factura_id: string
          porcentaje_aplicado: number
          updated_at: string
          utilidad_prorrateada_mxn: number
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          comision_devengada_id: string
          comision_mxn?: number
          created_at?: string
          desglose?: Json | null
          embarque_id?: string | null
          estado?: Database["public"]["Enums"]["estado_comision"]
          factura_id: string
          id?: string
          liquidacion_id?: string | null
          organization_id: string
          pago_factura_id: string
          porcentaje_aplicado?: number
          updated_at?: string
          utilidad_prorrateada_mxn?: number
        }
        Update: {
          broker_id?: string
          comision_devengada_id?: string
          comision_mxn?: number
          created_at?: string
          desglose?: Json | null
          embarque_id?: string | null
          estado?: Database["public"]["Enums"]["estado_comision"]
          factura_id?: string
          id?: string
          liquidacion_id?: string | null
          organization_id?: string
          pago_factura_id?: string
          porcentaje_aplicado?: number
          updated_at?: string
          utilidad_prorrateada_mxn?: number
        }
        Relationships: [
          {
            foreignKeyName: "comisiones_broker_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "crm_brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comisiones_broker_comision_devengada_id_fkey"
            columns: ["comision_devengada_id"]
            isOneToOne: true
            referencedRelation: "comisiones_devengadas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comisiones_broker_liquidacion_id_fkey"
            columns: ["liquidacion_id"]
            isOneToOne: false
            referencedRelation: "liquidaciones_broker"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comisiones_broker_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      comisiones_devengadas: {
        Row: {
          calculo_snapshot: Json | null
          comision_mxn: number
          created_at: string
          definitiva: boolean
          deleted_at: string | null
          deleted_by: string | null
          embarque_id: string | null
          estado: Database["public"]["Enums"]["estado_comision"]
          estado_previo_liquidacion:
            | Database["public"]["Enums"]["estado_comision"]
            | null
          factura_id: string
          id: string
          liquidacion_id: string | null
          monto_cobrado_mxn: number
          nota: string | null
          organization_id: string
          pago_factura_id: string
          pnl_base: number | null
          porcentaje_aplicado: number
          updated_at: string
          utilidad_prorrateada_mxn: number
          vendedora_id: string | null
        }
        ComputedFields: never
        Insert: {
          calculo_snapshot?: Json | null
          comision_mxn?: number
          created_at?: string
          definitiva?: boolean
          deleted_at?: string | null
          deleted_by?: string | null
          embarque_id?: string | null
          estado?: Database["public"]["Enums"]["estado_comision"]
          estado_previo_liquidacion?:
            | Database["public"]["Enums"]["estado_comision"]
            | null
          factura_id: string
          id?: string
          liquidacion_id?: string | null
          monto_cobrado_mxn?: number
          nota?: string | null
          organization_id: string
          pago_factura_id: string
          pnl_base?: number | null
          porcentaje_aplicado?: number
          updated_at?: string
          utilidad_prorrateada_mxn?: number
          vendedora_id?: string | null
        }
        Update: {
          calculo_snapshot?: Json | null
          comision_mxn?: number
          created_at?: string
          definitiva?: boolean
          deleted_at?: string | null
          deleted_by?: string | null
          embarque_id?: string | null
          estado?: Database["public"]["Enums"]["estado_comision"]
          estado_previo_liquidacion?:
            | Database["public"]["Enums"]["estado_comision"]
            | null
          factura_id?: string
          id?: string
          liquidacion_id?: string | null
          monto_cobrado_mxn?: number
          nota?: string | null
          organization_id?: string
          pago_factura_id?: string
          pnl_base?: number | null
          porcentaje_aplicado?: number
          updated_at?: string
          utilidad_prorrateada_mxn?: number
          vendedora_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "comisiones_devengadas_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comisiones_devengadas_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comisiones_devengadas_pago_factura_id_fkey"
            columns: ["pago_factura_id"]
            isOneToOne: true
            referencedRelation: "pagos_factura"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comisiones_devengadas_pago_factura_id_fkey"
            columns: ["pago_factura_id"]
            isOneToOne: true
            referencedRelation: "v_pagos_rep_pendientes"
            referencedColumns: ["pago_id"]
          },
          {
            foreignKeyName: "comisiones_devengadas_pago_factura_id_fkey"
            columns: ["pago_factura_id"]
            isOneToOne: true
            referencedRelation: "v_reps_historico"
            referencedColumns: ["id"]
          },
        ]
      }
      comisiones_excepciones: {
        Row: {
          activa: boolean
          cliente_id: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          embarque_id: string | null
          id: string
          motivo: string | null
          organization_id: string
          porcentaje: number
          updated_at: string
          vendedora_id: string
        }
        ComputedFields: never
        Insert: {
          activa?: boolean
          cliente_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          embarque_id?: string | null
          id?: string
          motivo?: string | null
          organization_id: string
          porcentaje: number
          updated_at?: string
          vendedora_id: string
        }
        Update: {
          activa?: boolean
          cliente_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          embarque_id?: string | null
          id?: string
          motivo?: string | null
          organization_id?: string
          porcentaje?: number
          updated_at?: string
          vendedora_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "comisiones_excepciones_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comisiones_excepciones_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
        ]
      }
      comisiones_recalculo_pendiente: {
        Row: {
          created_at: string
          etapa: string
          id: string
          intentos: number
          motivo: string
          organization_id: string
          pago_factura_id: string
          resuelto_at: string | null
          resultado_recalculo: string | null
          sqlerrm_text: string
          sqlstate_code: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          etapa: string
          id?: string
          intentos?: number
          motivo?: string
          organization_id: string
          pago_factura_id: string
          resuelto_at?: string | null
          resultado_recalculo?: string | null
          sqlerrm_text?: string
          sqlstate_code?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          etapa?: string
          id?: string
          intentos?: number
          motivo?: string
          organization_id?: string
          pago_factura_id?: string
          resuelto_at?: string | null
          resultado_recalculo?: string | null
          sqlerrm_text?: string
          sqlstate_code?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "comisiones_recalculo_pendiente_pago_factura_id_fkey"
            columns: ["pago_factura_id"]
            isOneToOne: false
            referencedRelation: "pagos_factura"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comisiones_recalculo_pendiente_pago_factura_id_fkey"
            columns: ["pago_factura_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_rep_pendientes"
            referencedColumns: ["pago_id"]
          },
          {
            foreignKeyName: "comisiones_recalculo_pendiente_pago_factura_id_fkey"
            columns: ["pago_factura_id"]
            isOneToOne: false
            referencedRelation: "v_reps_historico"
            referencedColumns: ["id"]
          },
        ]
      }
      comisiones_recuperaciones: {
        Row: {
          comision_id: string
          created_at: string
          created_by: string | null
          id: string
          liquidacion_id: string
          monto_mxn: number
          organization_id: string
          revertida_at: string | null
          revertida_por: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          comision_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          liquidacion_id: string
          monto_mxn: number
          organization_id: string
          revertida_at?: string | null
          revertida_por?: string | null
          updated_at?: string
        }
        Update: {
          comision_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          liquidacion_id?: string
          monto_mxn?: number
          organization_id?: string
          revertida_at?: string | null
          revertida_por?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "comisiones_recuperaciones_comision_id_fkey"
            columns: ["comision_id"]
            isOneToOne: false
            referencedRelation: "comisiones_devengadas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comisiones_recuperaciones_liquidacion_id_fkey"
            columns: ["liquidacion_id"]
            isOneToOne: false
            referencedRelation: "liquidaciones_comision"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "comisiones_recuperaciones_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      conceptos_costo: {
        Row: {
          autorizacion_estado: string
          autorizada_at: string | null
          autorizada_por: string | null
          client_request_id: string | null
          concepto: string
          contenedor_id: string | null
          cotizacion_costo_origen_id: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          demora_calculo_superado: boolean
          embarque_id: string
          estado_liquidacion: Database["public"]["Enums"]["estado_liquidacion"]
          fecha_pago: string | null
          fecha_vencimiento: string | null
          id: string
          moneda: Database["public"]["Enums"]["moneda"]
          monto: number
          motivo_rechazo: string | null
          organization_id: string
          origen: string
          proveedor_id: string | null
          proveedor_nombre: string
          referencia_pago: string | null
          tasa_iva_aplicada: number
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          autorizacion_estado?: string
          autorizada_at?: string | null
          autorizada_por?: string | null
          client_request_id?: string | null
          concepto: string
          contenedor_id?: string | null
          cotizacion_costo_origen_id?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          demora_calculo_superado?: boolean
          embarque_id: string
          estado_liquidacion?: Database["public"]["Enums"]["estado_liquidacion"]
          fecha_pago?: string | null
          fecha_vencimiento?: string | null
          id?: string
          moneda?: Database["public"]["Enums"]["moneda"]
          monto?: number
          motivo_rechazo?: string | null
          organization_id?: string
          origen?: string
          proveedor_id?: string | null
          proveedor_nombre?: string
          referencia_pago?: string | null
          tasa_iva_aplicada?: number
          updated_at?: string | null
        }
        Update: {
          autorizacion_estado?: string
          autorizada_at?: string | null
          autorizada_por?: string | null
          client_request_id?: string | null
          concepto?: string
          contenedor_id?: string | null
          cotizacion_costo_origen_id?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          demora_calculo_superado?: boolean
          embarque_id?: string
          estado_liquidacion?: Database["public"]["Enums"]["estado_liquidacion"]
          fecha_pago?: string | null
          fecha_vencimiento?: string | null
          id?: string
          moneda?: Database["public"]["Enums"]["moneda"]
          monto?: number
          motivo_rechazo?: string | null
          organization_id?: string
          origen?: string
          proveedor_id?: string | null
          proveedor_nombre?: string
          referencia_pago?: string | null
          tasa_iva_aplicada?: number
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cc_shipment_same_org_fk"
            columns: ["embarque_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "conceptos_costo_contenedor_id_fkey"
            columns: ["contenedor_id"]
            isOneToOne: false
            referencedRelation: "embarque_contenedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conceptos_costo_cotizacion_costo_origen_id_fkey"
            columns: ["cotizacion_costo_origen_id"]
            isOneToOne: false
            referencedRelation: "cotizacion_costos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conceptos_costo_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conceptos_costo_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conceptos_costo_proveedor_id_fkey"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
        ]
      }
      conceptos_factura: {
        Row: {
          cantidad: number
          clave_sat: string
          clave_unidad: string
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          descripcion: string
          embarque_id: string | null
          factura_id: string
          id: string
          moneda: Database["public"]["Enums"]["moneda"]
          monto_ret_isr: number
          monto_ret_iva: number
          organization_id: string
          origen_fiscal: Json | null
          precio_unitario: number
          proforma_id_origen: string | null
          tasa_iva_aplicada: number | null
          tasa_ret_isr: number
          tasa_ret_iva: number
          tipo_iva: string
          total: number
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          cantidad?: number
          clave_sat?: string
          clave_unidad?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          descripcion: string
          embarque_id?: string | null
          factura_id: string
          id?: string
          moneda?: Database["public"]["Enums"]["moneda"]
          monto_ret_isr?: number
          monto_ret_iva?: number
          organization_id?: string
          origen_fiscal?: Json | null
          precio_unitario?: number
          proforma_id_origen?: string | null
          tasa_iva_aplicada?: number | null
          tasa_ret_isr?: number
          tasa_ret_iva?: number
          tipo_iva?: string
          total?: number
          updated_at?: string | null
        }
        Update: {
          cantidad?: number
          clave_sat?: string
          clave_unidad?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          descripcion?: string
          embarque_id?: string | null
          factura_id?: string
          id?: string
          moneda?: Database["public"]["Enums"]["moneda"]
          monto_ret_isr?: number
          monto_ret_iva?: number
          organization_id?: string
          origen_fiscal?: Json | null
          precio_unitario?: number
          proforma_id_origen?: string | null
          tasa_iva_aplicada?: number | null
          tasa_ret_isr?: number
          tasa_ret_iva?: number
          tipo_iva?: string
          total?: number
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "conceptos_factura_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conceptos_factura_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conceptos_factura_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conceptos_factura_proforma_id_origen_fkey"
            columns: ["proforma_id_origen"]
            isOneToOne: false
            referencedRelation: "proformas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conceptos_factura_proforma_id_origen_fkey"
            columns: ["proforma_id_origen"]
            isOneToOne: false
            referencedRelation: "v_proforma_factura_link"
            referencedColumns: ["proforma_id"]
          },
        ]
      }
      conceptos_venta: {
        Row: {
          aplica_iva: boolean
          autorizacion_estado: string
          autorizada_at: string | null
          autorizada_por: string | null
          cantidad: number
          contenedor_id: string | null
          cotizacion_concepto_origen_id: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          demora_calculo_superado: boolean
          descripcion: string
          embarque_id: string
          estado_facturacion: string
          evaluacion_fiscal: Json | null
          id: string
          moneda: Database["public"]["Enums"]["moneda"]
          monto_ret_isr: number | null
          motivo_rechazo: string | null
          organization_id: string
          origen: string
          precio_unitario: number
          proforma_id: string | null
          tasa_iva_aplicada: number
          tasa_ret_isr: number | null
          tipo_iva: string | null
          total: number
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          aplica_iva?: boolean
          autorizacion_estado?: string
          autorizada_at?: string | null
          autorizada_por?: string | null
          cantidad?: number
          contenedor_id?: string | null
          cotizacion_concepto_origen_id?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          demora_calculo_superado?: boolean
          descripcion: string
          embarque_id: string
          estado_facturacion?: string
          evaluacion_fiscal?: Json | null
          id?: string
          moneda?: Database["public"]["Enums"]["moneda"]
          monto_ret_isr?: number | null
          motivo_rechazo?: string | null
          organization_id?: string
          origen?: string
          precio_unitario?: number
          proforma_id?: string | null
          tasa_iva_aplicada?: number
          tasa_ret_isr?: number | null
          tipo_iva?: string | null
          total?: number
          updated_at?: string | null
        }
        Update: {
          aplica_iva?: boolean
          autorizacion_estado?: string
          autorizada_at?: string | null
          autorizada_por?: string | null
          cantidad?: number
          contenedor_id?: string | null
          cotizacion_concepto_origen_id?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          demora_calculo_superado?: boolean
          descripcion?: string
          embarque_id?: string
          estado_facturacion?: string
          evaluacion_fiscal?: Json | null
          id?: string
          moneda?: Database["public"]["Enums"]["moneda"]
          monto_ret_isr?: number | null
          motivo_rechazo?: string | null
          organization_id?: string
          origen?: string
          precio_unitario?: number
          proforma_id?: string | null
          tasa_iva_aplicada?: number
          tasa_ret_isr?: number | null
          tipo_iva?: string | null
          total?: number
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "conceptos_venta_contenedor_id_fkey"
            columns: ["contenedor_id"]
            isOneToOne: false
            referencedRelation: "embarque_contenedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conceptos_venta_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conceptos_venta_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conceptos_venta_proforma_id_fkey"
            columns: ["proforma_id"]
            isOneToOne: false
            referencedRelation: "proformas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conceptos_venta_proforma_id_fkey"
            columns: ["proforma_id"]
            isOneToOne: false
            referencedRelation: "v_proforma_factura_link"
            referencedColumns: ["proforma_id"]
          },
        ]
      }
      configuracion: {
        Row: {
          categoria: string
          clave: string
          created_at: string
          descripcion: string
          id: string
          organization_id: string
          updated_at: string
          valor: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          categoria: string
          clave: string
          created_at?: string
          descripcion?: string
          id?: string
          organization_id?: string
          updated_at?: string
          valor?: NonNullable<Json>
        }
        Update: {
          categoria?: string
          clave?: string
          created_at?: string
          descripcion?: string
          id?: string
          organization_id?: string
          updated_at?: string
          valor?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "configuracion_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      configuracion_global: {
        Row: {
          categoria: string
          clave: string
          created_at: string | null
          descripcion: string
          id: string
          updated_at: string | null
          valor: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          categoria: string
          clave: string
          created_at?: string | null
          descripcion?: string
          id?: string
          updated_at?: string | null
          valor?: NonNullable<Json>
        }
        Update: {
          categoria?: string
          clave?: string
          created_at?: string | null
          descripcion?: string
          id?: string
          updated_at?: string | null
          valor?: NonNullable<Json>
        }
        Relationships: []
      }
      contactos_cliente: {
        Row: {
          ciudad: string
          cliente_id: string
          contacto: string
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          direccion: string
          email: string
          id: string
          nombre: string
          organization_id: string
          pais: string
          rfc: string
          telefono: string
          tipo: Database["public"]["Enums"]["tipo_contacto"]
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          ciudad?: string
          cliente_id: string
          contacto?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          direccion?: string
          email?: string
          id?: string
          nombre: string
          organization_id?: string
          pais?: string
          rfc?: string
          telefono?: string
          tipo?: Database["public"]["Enums"]["tipo_contacto"]
          updated_at?: string | null
        }
        Update: {
          ciudad?: string
          cliente_id?: string
          contacto?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          direccion?: string
          email?: string
          id?: string
          nombre?: string
          organization_id?: string
          pais?: string
          rfc?: string
          telefono?: string
          tipo?: Database["public"]["Enums"]["tipo_contacto"]
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contactos_cliente_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contactos_cliente_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      costeo_agentes: {
        Row: {
          activo: boolean
          contacto_tarifario: string | null
          created_at: string
          dias_credito: number
          email: string | null
          id: string
          nombre: string
          notas: string | null
          organization_id: string
          pais: string
          proveedor_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          contacto_tarifario?: string | null
          created_at?: string
          dias_credito?: number
          email?: string | null
          id?: string
          nombre: string
          notas?: string | null
          organization_id: string
          pais?: string
          proveedor_id: string
          updated_at?: string
        }
        Update: {
          activo?: boolean
          contacto_tarifario?: string | null
          created_at?: string
          dias_credito?: number
          email?: string | null
          id?: string
          nombre?: string
          notas?: string | null
          organization_id?: string
          pais?: string
          proveedor_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "costeo_agentes_proveedor_id_fkey"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
        ]
      }
      costeo_cargos_fob_agente: {
        Row: {
          agente_id: string
          aplica_iva: boolean
          concepto: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          id: string
          moneda: string
          monto: number
          organization_id: string
          unidad: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agente_id: string
          aplica_iva?: boolean
          concepto?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          moneda?: string
          monto: number
          organization_id: string
          unidad?: string | null
          updated_at?: string
        }
        Update: {
          agente_id?: string
          aplica_iva?: boolean
          concepto?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          moneda?: string
          monto?: number
          organization_id?: string
          unidad?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "costeo_cargos_fob_agente_agente_id_fkey"
            columns: ["agente_id"]
            isOneToOne: false
            referencedRelation: "costeo_agentes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_cargos_fob_agente_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      costeo_cargos_locales_naviera: {
        Row: {
          aplica_iva: boolean
          concepto: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          id: string
          moneda: string
          monto: number
          naviera_id: string
          organization_id: string
          unidad: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          aplica_iva?: boolean
          concepto?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          moneda?: string
          monto: number
          naviera_id: string
          organization_id: string
          unidad?: string | null
          updated_at?: string
        }
        Update: {
          aplica_iva?: boolean
          concepto?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          moneda?: string
          monto?: number
          naviera_id?: string
          organization_id?: string
          unidad?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "costeo_cargos_locales_naviera_naviera_id_fkey"
            columns: ["naviera_id"]
            isOneToOne: false
            referencedRelation: "navieras"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_cargos_locales_naviera_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      costeo_demoras_venta_tarifa: {
        Row: {
          created_at: string
          desde_dia: number
          hasta_dia: number | null
          id: string
          monto_por_dia_usd: number
          notas: string | null
          organization_id: string
          tipo_contenedor_id: string
          updated_at: string
          vigente_desde: string
          vigente_hasta: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          desde_dia: number
          hasta_dia?: number | null
          id?: string
          monto_por_dia_usd: number
          notas?: string | null
          organization_id?: string
          tipo_contenedor_id: string
          updated_at?: string
          vigente_desde?: string
          vigente_hasta?: string | null
        }
        Update: {
          created_at?: string
          desde_dia?: number
          hasta_dia?: number | null
          id?: string
          monto_por_dia_usd?: number
          notas?: string | null
          organization_id?: string
          tipo_contenedor_id?: string
          updated_at?: string
          vigente_desde?: string
          vigente_hasta?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "costeo_demoras_venta_tarifa_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_demoras_venta_tarifa_tipo_contenedor_id_fkey"
            columns: ["tipo_contenedor_id"]
            isOneToOne: false
            referencedRelation: "tipos_contenedor"
            referencedColumns: ["id"]
          },
        ]
      }
      costeo_naviera_demoras_tarifa: {
        Row: {
          created_at: string
          desde_dia: number
          hasta_dia: number | null
          id: string
          moneda: string
          monto_por_dia: number
          naviera_condicion_id: string
          organization_id: string
          tipo_contenedor_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          desde_dia: number
          hasta_dia?: number | null
          id?: string
          moneda?: string
          monto_por_dia: number
          naviera_condicion_id: string
          organization_id: string
          tipo_contenedor_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          desde_dia?: number
          hasta_dia?: number | null
          id?: string
          moneda?: string
          monto_por_dia?: number
          naviera_condicion_id?: string
          organization_id?: string
          tipo_contenedor_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "costeo_demoras_tarifa_org_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_naviera_demoras_tarifa_naviera_condicion_id_fkey"
            columns: ["naviera_condicion_id"]
            isOneToOne: false
            referencedRelation: "costeo_navieras_condiciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_naviera_demoras_tarifa_naviera_condicion_id_fkey"
            columns: ["naviera_condicion_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas_vigentes_v"
            referencedColumns: ["naviera_condicion_id"]
          },
          {
            foreignKeyName: "costeo_naviera_demoras_tarifa_tipo_contenedor_id_fkey"
            columns: ["tipo_contenedor_id"]
            isOneToOne: false
            referencedRelation: "tipos_contenedor"
            referencedColumns: ["id"]
          },
        ]
      }
      costeo_navieras_condiciones: {
        Row: {
          carta_garantia_folio: string | null
          carta_garantia_notas: string | null
          carta_garantia_vigente_hasta: string | null
          created_at: string
          deposito_contenedor_usd: number
          dias_libres_demoras_default: number
          frecuencia: string | null
          id: string
          moneda_demoras: string
          naviera_id: string
          notas: string | null
          organization_id: string
          proveedor_id: string
          tiene_carta_garantia: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          carta_garantia_folio?: string | null
          carta_garantia_notas?: string | null
          carta_garantia_vigente_hasta?: string | null
          created_at?: string
          deposito_contenedor_usd?: number
          dias_libres_demoras_default?: number
          frecuencia?: string | null
          id?: string
          moneda_demoras?: string
          naviera_id: string
          notas?: string | null
          organization_id: string
          proveedor_id: string
          tiene_carta_garantia?: boolean
          updated_at?: string
        }
        Update: {
          carta_garantia_folio?: string | null
          carta_garantia_notas?: string | null
          carta_garantia_vigente_hasta?: string | null
          created_at?: string
          deposito_contenedor_usd?: number
          dias_libres_demoras_default?: number
          frecuencia?: string | null
          id?: string
          moneda_demoras?: string
          naviera_id?: string
          notas?: string | null
          organization_id?: string
          proveedor_id?: string
          tiene_carta_garantia?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "costeo_navieras_condiciones_naviera_id_fkey"
            columns: ["naviera_id"]
            isOneToOne: false
            referencedRelation: "navieras"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_navieras_condiciones_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_navieras_condiciones_proveedor_id_fkey"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
        ]
      }
      costeo_rutas: {
        Row: {
          activa: boolean
          created_at: string
          id: string
          organization_id: string
          puerto_destino_id: string
          puerto_origen_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activa?: boolean
          created_at?: string
          id?: string
          organization_id: string
          puerto_destino_id: string
          puerto_origen_id: string
          updated_at?: string
        }
        Update: {
          activa?: boolean
          created_at?: string
          id?: string
          organization_id?: string
          puerto_destino_id?: string
          puerto_origen_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "costeo_rutas_puerto_destino_id_fkey"
            columns: ["puerto_destino_id"]
            isOneToOne: false
            referencedRelation: "puertos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_rutas_puerto_origen_id_fkey"
            columns: ["puerto_origen_id"]
            isOneToOne: false
            referencedRelation: "puertos"
            referencedColumns: ["id"]
          },
        ]
      }
      costeo_tarifa_recargos: {
        Row: {
          ambito: string
          aplica_impuesto: boolean
          base: string
          concepto: string
          created_at: string
          id: string
          incluido_en_total: boolean
          lado: string
          minimo: number | null
          moneda: string
          monto: number
          organization_id: string
          proveedor: string | null
          tarifa_id: string
        }
        ComputedFields: never
        Insert: {
          ambito?: string
          aplica_impuesto?: boolean
          base?: string
          concepto: string
          created_at?: string
          id?: string
          incluido_en_total?: boolean
          lado: string
          minimo?: number | null
          moneda?: string
          monto?: number
          organization_id: string
          proveedor?: string | null
          tarifa_id: string
        }
        Update: {
          ambito?: string
          aplica_impuesto?: boolean
          base?: string
          concepto?: string
          created_at?: string
          id?: string
          incluido_en_total?: boolean
          lado?: string
          minimo?: number | null
          moneda?: string
          monto?: number
          organization_id?: string
          proveedor?: string | null
          tarifa_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "costeo_tarifa_recargos_org_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_tarifa_recargos_tarifa_id_fkey"
            columns: ["tarifa_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_tarifa_recargos_tarifa_id_fkey"
            columns: ["tarifa_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas_vigentes_v"
            referencedColumns: ["id"]
          },
        ]
      }
      costeo_tarifa_tramos: {
        Row: {
          created_at: string
          desde_kg: number
          id: string
          organization_id: string
          precio: number
          tarifa_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          desde_kg: number
          id?: string
          organization_id: string
          precio: number
          tarifa_id: string
        }
        Update: {
          created_at?: string
          desde_kg?: number
          id?: string
          organization_id?: string
          precio?: number
          tarifa_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "costeo_tarifa_tramos_tarifa_id_fkey"
            columns: ["tarifa_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_tarifa_tramos_tarifa_id_fkey"
            columns: ["tarifa_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas_vigentes_v"
            referencedColumns: ["id"]
          },
        ]
      }
      costeo_tarifas: {
        Row: {
          aerolinea: string | null
          aeropuerto_destino: string | null
          aeropuerto_origen: string | null
          agente_id: string
          almacenaje_periodicidad: string | null
          almacenaje_unidad_cobro: string | null
          aprobada_en: string | null
          aprobada_por: string | null
          carta_garantia: boolean | null
          creado_por: string | null
          created_at: string
          destino_ciudad: string | null
          destino_cp: string | null
          dias_libres_almacenaje_lcl: number | null
          dias_libres_demoras: number
          escalas: string[] | null
          estado: string
          estado_aprobacion: string
          flete_base: number
          frecuencia_override: string | null
          id: string
          minimo: number | null
          modo: string
          moneda: string
          motivo_rechazo: string | null
          naviera_id: string | null
          notas: string | null
          organization_id: string
          origen_ciudad: string | null
          origen_cp: string | null
          proveedor_id: string | null
          reemplazada_por: string | null
          ruta_id: string | null
          solicitud_pricing_id: string | null
          submodalidad: string | null
          tipo_contenedor_id: string | null
          tipo_unidad: string | null
          transit_time_dias: number | null
          unidad_flete: string | null
          updated_at: string
          vigente_desde: string
          vigente_hasta: string
        }
        ComputedFields: never
        Insert: {
          aerolinea?: string | null
          aeropuerto_destino?: string | null
          aeropuerto_origen?: string | null
          agente_id: string
          almacenaje_periodicidad?: string | null
          almacenaje_unidad_cobro?: string | null
          aprobada_en?: string | null
          aprobada_por?: string | null
          carta_garantia?: boolean | null
          creado_por?: string | null
          created_at?: string
          destino_ciudad?: string | null
          destino_cp?: string | null
          dias_libres_almacenaje_lcl?: number | null
          dias_libres_demoras?: number
          escalas?: string[] | null
          estado?: string
          estado_aprobacion?: string
          flete_base: number
          frecuencia_override?: string | null
          id?: string
          minimo?: number | null
          modo?: string
          moneda?: string
          motivo_rechazo?: string | null
          naviera_id?: string | null
          notas?: string | null
          organization_id: string
          origen_ciudad?: string | null
          origen_cp?: string | null
          proveedor_id?: string | null
          reemplazada_por?: string | null
          ruta_id?: string | null
          solicitud_pricing_id?: string | null
          submodalidad?: string | null
          tipo_contenedor_id?: string | null
          tipo_unidad?: string | null
          transit_time_dias?: number | null
          unidad_flete?: string | null
          updated_at?: string
          vigente_desde: string
          vigente_hasta: string
        }
        Update: {
          aerolinea?: string | null
          aeropuerto_destino?: string | null
          aeropuerto_origen?: string | null
          agente_id?: string
          almacenaje_periodicidad?: string | null
          almacenaje_unidad_cobro?: string | null
          aprobada_en?: string | null
          aprobada_por?: string | null
          carta_garantia?: boolean | null
          creado_por?: string | null
          created_at?: string
          destino_ciudad?: string | null
          destino_cp?: string | null
          dias_libres_almacenaje_lcl?: number | null
          dias_libres_demoras?: number
          escalas?: string[] | null
          estado?: string
          estado_aprobacion?: string
          flete_base?: number
          frecuencia_override?: string | null
          id?: string
          minimo?: number | null
          modo?: string
          moneda?: string
          motivo_rechazo?: string | null
          naviera_id?: string | null
          notas?: string | null
          organization_id?: string
          origen_ciudad?: string | null
          origen_cp?: string | null
          proveedor_id?: string | null
          reemplazada_por?: string | null
          ruta_id?: string | null
          solicitud_pricing_id?: string | null
          submodalidad?: string | null
          tipo_contenedor_id?: string | null
          tipo_unidad?: string | null
          transit_time_dias?: number | null
          unidad_flete?: string | null
          updated_at?: string
          vigente_desde?: string
          vigente_hasta?: string
        }
        Relationships: [
          {
            foreignKeyName: "costeo_tarifas_aeropuerto_destino_fkey"
            columns: ["aeropuerto_destino"]
            isOneToOne: false
            referencedRelation: "aeropuertos"
            referencedColumns: ["iata"]
          },
          {
            foreignKeyName: "costeo_tarifas_aeropuerto_origen_fkey"
            columns: ["aeropuerto_origen"]
            isOneToOne: false
            referencedRelation: "aeropuertos"
            referencedColumns: ["iata"]
          },
          {
            foreignKeyName: "costeo_tarifas_agente_id_fkey"
            columns: ["agente_id"]
            isOneToOne: false
            referencedRelation: "costeo_agentes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_tarifas_naviera_id_fkey"
            columns: ["naviera_id"]
            isOneToOne: false
            referencedRelation: "navieras"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_tarifas_proveedor_id_fkey"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_tarifas_reemplazada_por_fkey"
            columns: ["reemplazada_por"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_tarifas_reemplazada_por_fkey"
            columns: ["reemplazada_por"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas_vigentes_v"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_tarifas_ruta_id_fkey"
            columns: ["ruta_id"]
            isOneToOne: false
            referencedRelation: "costeo_rutas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_tarifas_solicitud_pricing_id_fkey"
            columns: ["solicitud_pricing_id"]
            isOneToOne: false
            referencedRelation: "crm_solicitudes_pricing"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_tarifas_tipo_contenedor_id_fkey"
            columns: ["tipo_contenedor_id"]
            isOneToOne: false
            referencedRelation: "tipos_contenedor"
            referencedColumns: ["id"]
          },
        ]
      }
      cotizacion_costos: {
        Row: {
          cantidad: number
          concepto: string
          costeo_tarifa_id: string | null
          costeo_tarifa_recargo_id: string | null
          costo_total: number | null
          costo_unitario: number
          cotizacion_id: string
          created_at: string | null
          deleted_at: string | null
          deleted_by: string | null
          id: string
          moneda: string
          notas: string
          organization_id: string
          origen_venta_id: string | null
          porcentaje_profit: number | null
          precio_total: number | null
          precio_venta: number
          profit: number | null
          proveedor: string
          unidad_medida: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          cantidad?: number
          concepto: string
          costeo_tarifa_id?: string | null
          costeo_tarifa_recargo_id?: string | null
          costo_total?: never
          costo_unitario?: number
          cotizacion_id: string
          created_at?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          moneda: string
          notas?: string
          organization_id?: string
          origen_venta_id?: string | null
          porcentaje_profit?: never
          precio_total?: never
          precio_venta?: number
          profit?: never
          proveedor?: string
          unidad_medida?: string
          updated_at?: string | null
        }
        Update: {
          cantidad?: number
          concepto?: string
          costeo_tarifa_id?: string | null
          costeo_tarifa_recargo_id?: string | null
          costo_total?: never
          costo_unitario?: number
          cotizacion_id?: string
          created_at?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          moneda?: string
          notas?: string
          organization_id?: string
          origen_venta_id?: string | null
          porcentaje_profit?: never
          precio_total?: never
          precio_venta?: number
          profit?: never
          proveedor?: string
          unidad_medida?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cotizacion_costos_costeo_tarifa_id_fkey"
            columns: ["costeo_tarifa_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizacion_costos_costeo_tarifa_id_fkey"
            columns: ["costeo_tarifa_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas_vigentes_v"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizacion_costos_costeo_tarifa_recargo_id_fkey"
            columns: ["costeo_tarifa_recargo_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifa_recargos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizacion_costos_cotizacion_id_fkey"
            columns: ["cotizacion_id"]
            isOneToOne: false
            referencedRelation: "cotizaciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizacion_costos_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      cotizacion_costos_historico: {
        Row: {
          archivada_en: string
          archivada_por: string | null
          cantidad: number
          concepto: string
          costeo_tarifa_id: string | null
          costeo_tarifa_recargo_id: string | null
          costo_total: number | null
          costo_unitario: number
          cotizacion_id: string
          created_at: string
          id: string
          moneda: string
          motivo: string | null
          notas: string
          organization_id: string
          origen_costo_id: string
          porcentaje_profit: number | null
          precio_total: number | null
          precio_venta: number
          profit: number | null
          proveedor: string
          unidad_medida: string
          version: number
        }
        ComputedFields: never
        Insert: {
          archivada_en?: string
          archivada_por?: string | null
          cantidad?: number
          concepto: string
          costeo_tarifa_id?: string | null
          costeo_tarifa_recargo_id?: string | null
          costo_total?: number | null
          costo_unitario?: number
          cotizacion_id: string
          created_at?: string
          id?: string
          moneda: string
          motivo?: string | null
          notas?: string
          organization_id: string
          origen_costo_id: string
          porcentaje_profit?: number | null
          precio_total?: number | null
          precio_venta?: number
          profit?: number | null
          proveedor?: string
          unidad_medida?: string
          version: number
        }
        Update: {
          archivada_en?: string
          archivada_por?: string | null
          cantidad?: number
          concepto?: string
          costeo_tarifa_id?: string | null
          costeo_tarifa_recargo_id?: string | null
          costo_total?: number | null
          costo_unitario?: number
          cotizacion_id?: string
          created_at?: string
          id?: string
          moneda?: string
          motivo?: string | null
          notas?: string
          organization_id?: string
          origen_costo_id?: string
          porcentaje_profit?: number | null
          precio_total?: number | null
          precio_venta?: number
          profit?: number | null
          proveedor?: string
          unidad_medida?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "cotizacion_costos_historico_cotizacion_id_fkey"
            columns: ["cotizacion_id"]
            isOneToOne: false
            referencedRelation: "cotizaciones"
            referencedColumns: ["id"]
          },
        ]
      }
      cotizacion_envios: {
        Row: {
          asunto: string | null
          cc: NonNullable<Json>
          cotizacion_id: string
          created_at: string
          destinatarios: NonNullable<Json>
          enviado_por: string | null
          error: string | null
          estado: string
          id: string
          mensaje: string | null
          organization_id: string
          pdf_link_publico: string | null
          pdf_storage_path: string | null
        }
        ComputedFields: never
        Insert: {
          asunto?: string | null
          cc?: NonNullable<Json>
          cotizacion_id: string
          created_at?: string
          destinatarios?: NonNullable<Json>
          enviado_por?: string | null
          error?: string | null
          estado?: string
          id?: string
          mensaje?: string | null
          organization_id: string
          pdf_link_publico?: string | null
          pdf_storage_path?: string | null
        }
        Update: {
          asunto?: string | null
          cc?: NonNullable<Json>
          cotizacion_id?: string
          created_at?: string
          destinatarios?: NonNullable<Json>
          enviado_por?: string | null
          error?: string | null
          estado?: string
          id?: string
          mensaje?: string | null
          organization_id?: string
          pdf_link_publico?: string | null
          pdf_storage_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cotizacion_envios_cotizacion_id_fkey"
            columns: ["cotizacion_id"]
            isOneToOne: false
            referencedRelation: "cotizaciones"
            referencedColumns: ["id"]
          },
        ]
      }
      cotizacion_handovers: {
        Row: {
          coordinador_id: string | null
          cotizacion_id: string
          created_at: string
          id: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          coordinador_id?: string | null
          cotizacion_id: string
          created_at?: string
          id?: string
          organization_id: string
        }
        Update: {
          coordinador_id?: string | null
          cotizacion_id?: string
          created_at?: string
          id?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cotizacion_handovers_cotizacion_id_fkey"
            columns: ["cotizacion_id"]
            isOneToOne: true
            referencedRelation: "cotizaciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizacion_handovers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      cotizacion_plantillas: {
        Row: {
          created_at: string
          deleted_at: string | null
          descripcion: string | null
          id: string
          nombre: string
          organization_id: string
          payload: NonNullable<Json>
          ultima_uso_at: string | null
          updated_at: string
          usuario_id: string | null
          veces_usada: number
          visibilidad: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          descripcion?: string | null
          id?: string
          nombre: string
          organization_id: string
          payload: NonNullable<Json>
          ultima_uso_at?: string | null
          updated_at?: string
          usuario_id?: string | null
          veces_usada?: number
          visibilidad?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          descripcion?: string | null
          id?: string
          nombre?: string
          organization_id?: string
          payload?: NonNullable<Json>
          ultima_uso_at?: string | null
          updated_at?: string
          usuario_id?: string | null
          veces_usada?: number
          visibilidad?: string
        }
        Relationships: [
          {
            foreignKeyName: "cotizacion_plantillas_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      cotizacion_revisiones_fiscales: {
        Row: {
          actor_id: string
          conceptos_anteriores: NonNullable<Json>
          cotizacion_id: string
          created_at: string
          estado_anterior: string
          id: string
          motivo: string
          organization_id: string
          snapshot_anterior: NonNullable<Json>
          transaccion: number
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          conceptos_anteriores: NonNullable<Json>
          cotizacion_id: string
          created_at?: string
          estado_anterior: string
          id?: string
          motivo: string
          organization_id: string
          snapshot_anterior: NonNullable<Json>
          transaccion: number
        }
        Update: {
          actor_id?: string
          conceptos_anteriores?: NonNullable<Json>
          cotizacion_id?: string
          created_at?: string
          estado_anterior?: string
          id?: string
          motivo?: string
          organization_id?: string
          snapshot_anterior?: NonNullable<Json>
          transaccion?: number
        }
        Relationships: [
          {
            foreignKeyName: "cotizacion_revisiones_fiscales_cotizacion_id_fkey"
            columns: ["cotizacion_id"]
            isOneToOne: false
            referencedRelation: "cotizaciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizacion_revisiones_fiscales_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      cotizacion_versiones: {
        Row: {
          costos_snapshot: NonNullable<Json>
          cotizacion_id: string
          created_at: string
          created_by: string | null
          estado_al_snapshot: string
          folio: string
          id: string
          organization_id: string
          snapshot: NonNullable<Json>
          version_num: number
        }
        ComputedFields: never
        Insert: {
          costos_snapshot?: NonNullable<Json>
          cotizacion_id: string
          created_at?: string
          created_by?: string | null
          estado_al_snapshot: string
          folio: string
          id?: string
          organization_id: string
          snapshot: NonNullable<Json>
          version_num: number
        }
        Update: {
          costos_snapshot?: NonNullable<Json>
          cotizacion_id?: string
          created_at?: string
          created_by?: string | null
          estado_al_snapshot?: string
          folio?: string
          id?: string
          organization_id?: string
          snapshot?: NonNullable<Json>
          version_num?: number
        }
        Relationships: [
          {
            foreignKeyName: "cotizacion_versiones_cotizacion_id_fkey"
            columns: ["cotizacion_id"]
            isOneToOne: false
            referencedRelation: "cotizaciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizacion_versiones_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      cotizaciones: {
        Row: {
          aceptada_en: string | null
          aceptada_por: string | null
          agente_id: string | null
          almacenaje_cantidad: number | null
          almacenaje_fecha_ingreso: string | null
          almacenaje_fecha_salida: string | null
          almacenaje_notas: string | null
          almacenaje_tarifa_id: string | null
          autorizacion_motivo: string | null
          autorizacion_solicitada_at: string | null
          autorizada_at: string | null
          autorizada_por: string | null
          baterias_litio: boolean | null
          carta_garantia: boolean
          cliente_id: string | null
          cliente_nombre: string
          comentario_cliente: string | null
          conceptos_venta: NonNullable<Json>
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          descripcion_adicional: string
          descripcion_mercancia: string
          destino: string
          dias_almacenaje: number
          dias_libres_destino: number
          dimensiones_aereas: NonNullable<Json>
          dimensiones_lcl: NonNullable<Json>
          duplicada_de_id: string | null
          embarque_id: string | null
          es_prospecto: boolean
          estado: Database["public"]["Enums"]["estado_cotizacion"]
          estado_anterior:
            | Database["public"]["Enums"]["estado_cotizacion"]
            | null
          estado_revalidacion: string
          evaluacion_fiscal: Json | null
          fecha_aceptacion: string | null
          fecha_envio: string | null
          fecha_estimada_operacion: string | null
          fecha_rechazo: string | null
          fecha_vigencia: string | null
          folio: string
          frecuencia: string
          handover_liberado_at: string | null
          id: string
          incoterm: Database["public"]["Enums"]["incoterm"]
          known_shipper: boolean | null
          lcl_consolidador_id: string | null
          lcl_dias_libres_almacenaje: number | null
          lcl_minimo_flete: number | null
          lcl_tarifa_wm: number | null
          margen_autorizado_pct: number | null
          modalidad_equipo: string | null
          modo: Database["public"]["Enums"]["modo_transporte"]
          moneda: Database["public"]["Enums"]["moneda"]
          msds_archivo: string | null
          naviera_id: string | null
          notas: string | null
          notificado_handover_at: string | null
          num_contenedores: number
          operador: string
          oportunidad_id: string | null
          organization_id: string
          origen: string
          origen_portal: boolean
          peso_fisico_kg: number | null
          peso_kg: number
          piezas: number
          pricing_solicitud_id: string | null
          prospecto_contacto: string
          prospecto_email: string
          prospecto_empresa: string
          prospecto_telefono: string
          puerto_destino_id: string | null
          puerto_origen_id: string | null
          punto_intermedio: string | null
          revalidacion_delta_jsonb: Json | null
          revalidacion_resuelta_en: string | null
          revalidacion_solicitada_en: string | null
          ruta_texto: string
          sector_economico: string
          seguro: boolean
          sin_desglose_costos: boolean
          subtotal: number
          tarifa_id: string | null
          tarifa_override: NonNullable<Json>
          tarifas_informativas: NonNullable<Json>
          tiempo_transito_dias: number | null
          tipo: Database["public"]["Enums"]["tipo_operacion"]
          tipo_aeronave: string | null
          tipo_cambio_usd: number | null
          tipo_carga: string
          tipo_contenedor: string | null
          tipo_documento: string
          tipo_embarque: string
          tipo_movimiento: string
          tipo_peso: string
          tipo_unidad: string | null
          updated_at: string
          validez_propuesta: string | null
          valor_seguro_usd: number
          vendedor_email: string | null
          vendedor_id: string | null
          version: number
          version_aceptada: number | null
          vigencia_desde: string | null
          vigencia_dias: number
          vigencia_hasta: string | null
          volumen_m3: number
        }
        ComputedFields: never
        Insert: {
          aceptada_en?: string | null
          aceptada_por?: string | null
          agente_id?: string | null
          almacenaje_cantidad?: number | null
          almacenaje_fecha_ingreso?: string | null
          almacenaje_fecha_salida?: string | null
          almacenaje_notas?: string | null
          almacenaje_tarifa_id?: string | null
          autorizacion_motivo?: string | null
          autorizacion_solicitada_at?: string | null
          autorizada_at?: string | null
          autorizada_por?: string | null
          baterias_litio?: boolean | null
          carta_garantia?: boolean
          cliente_id?: string | null
          cliente_nombre?: string
          comentario_cliente?: string | null
          conceptos_venta?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          descripcion_adicional?: string
          descripcion_mercancia?: string
          destino?: string
          dias_almacenaje?: number
          dias_libres_destino?: number
          dimensiones_aereas?: NonNullable<Json>
          dimensiones_lcl?: NonNullable<Json>
          duplicada_de_id?: string | null
          embarque_id?: string | null
          es_prospecto?: boolean
          estado?: Database["public"]["Enums"]["estado_cotizacion"]
          estado_anterior?:
            | Database["public"]["Enums"]["estado_cotizacion"]
            | null
          estado_revalidacion?: string
          evaluacion_fiscal?: Json | null
          fecha_aceptacion?: string | null
          fecha_envio?: string | null
          fecha_estimada_operacion?: string | null
          fecha_rechazo?: string | null
          fecha_vigencia?: string | null
          folio: string
          frecuencia?: string
          handover_liberado_at?: string | null
          id?: string
          incoterm?: Database["public"]["Enums"]["incoterm"]
          known_shipper?: boolean | null
          lcl_consolidador_id?: string | null
          lcl_dias_libres_almacenaje?: number | null
          lcl_minimo_flete?: number | null
          lcl_tarifa_wm?: number | null
          margen_autorizado_pct?: number | null
          modalidad_equipo?: string | null
          modo: Database["public"]["Enums"]["modo_transporte"]
          moneda?: Database["public"]["Enums"]["moneda"]
          msds_archivo?: string | null
          naviera_id?: string | null
          notas?: string | null
          notificado_handover_at?: string | null
          num_contenedores?: number
          operador?: string
          oportunidad_id?: string | null
          organization_id?: string
          origen?: string
          origen_portal?: boolean
          peso_fisico_kg?: number | null
          peso_kg?: number
          piezas?: number
          pricing_solicitud_id?: string | null
          prospecto_contacto?: string
          prospecto_email?: string
          prospecto_empresa?: string
          prospecto_telefono?: string
          puerto_destino_id?: string | null
          puerto_origen_id?: string | null
          punto_intermedio?: string | null
          revalidacion_delta_jsonb?: Json | null
          revalidacion_resuelta_en?: string | null
          revalidacion_solicitada_en?: string | null
          ruta_texto?: string
          sector_economico?: string
          seguro?: boolean
          sin_desglose_costos?: boolean
          subtotal?: number
          tarifa_id?: string | null
          tarifa_override?: NonNullable<Json>
          tarifas_informativas?: NonNullable<Json>
          tiempo_transito_dias?: number | null
          tipo: Database["public"]["Enums"]["tipo_operacion"]
          tipo_aeronave?: string | null
          tipo_cambio_usd?: number | null
          tipo_carga?: string
          tipo_contenedor?: string | null
          tipo_documento?: string
          tipo_embarque?: string
          tipo_movimiento?: string
          tipo_peso?: string
          tipo_unidad?: string | null
          updated_at?: string
          validez_propuesta?: string | null
          valor_seguro_usd?: number
          vendedor_email?: string | null
          vendedor_id?: string | null
          version?: number
          version_aceptada?: number | null
          vigencia_desde?: string | null
          vigencia_dias?: number
          vigencia_hasta?: string | null
          volumen_m3?: number
        }
        Update: {
          aceptada_en?: string | null
          aceptada_por?: string | null
          agente_id?: string | null
          almacenaje_cantidad?: number | null
          almacenaje_fecha_ingreso?: string | null
          almacenaje_fecha_salida?: string | null
          almacenaje_notas?: string | null
          almacenaje_tarifa_id?: string | null
          autorizacion_motivo?: string | null
          autorizacion_solicitada_at?: string | null
          autorizada_at?: string | null
          autorizada_por?: string | null
          baterias_litio?: boolean | null
          carta_garantia?: boolean
          cliente_id?: string | null
          cliente_nombre?: string
          comentario_cliente?: string | null
          conceptos_venta?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          descripcion_adicional?: string
          descripcion_mercancia?: string
          destino?: string
          dias_almacenaje?: number
          dias_libres_destino?: number
          dimensiones_aereas?: NonNullable<Json>
          dimensiones_lcl?: NonNullable<Json>
          duplicada_de_id?: string | null
          embarque_id?: string | null
          es_prospecto?: boolean
          estado?: Database["public"]["Enums"]["estado_cotizacion"]
          estado_anterior?:
            | Database["public"]["Enums"]["estado_cotizacion"]
            | null
          estado_revalidacion?: string
          evaluacion_fiscal?: Json | null
          fecha_aceptacion?: string | null
          fecha_envio?: string | null
          fecha_estimada_operacion?: string | null
          fecha_rechazo?: string | null
          fecha_vigencia?: string | null
          folio?: string
          frecuencia?: string
          handover_liberado_at?: string | null
          id?: string
          incoterm?: Database["public"]["Enums"]["incoterm"]
          known_shipper?: boolean | null
          lcl_consolidador_id?: string | null
          lcl_dias_libres_almacenaje?: number | null
          lcl_minimo_flete?: number | null
          lcl_tarifa_wm?: number | null
          margen_autorizado_pct?: number | null
          modalidad_equipo?: string | null
          modo?: Database["public"]["Enums"]["modo_transporte"]
          moneda?: Database["public"]["Enums"]["moneda"]
          msds_archivo?: string | null
          naviera_id?: string | null
          notas?: string | null
          notificado_handover_at?: string | null
          num_contenedores?: number
          operador?: string
          oportunidad_id?: string | null
          organization_id?: string
          origen?: string
          origen_portal?: boolean
          peso_fisico_kg?: number | null
          peso_kg?: number
          piezas?: number
          pricing_solicitud_id?: string | null
          prospecto_contacto?: string
          prospecto_email?: string
          prospecto_empresa?: string
          prospecto_telefono?: string
          puerto_destino_id?: string | null
          puerto_origen_id?: string | null
          punto_intermedio?: string | null
          revalidacion_delta_jsonb?: Json | null
          revalidacion_resuelta_en?: string | null
          revalidacion_solicitada_en?: string | null
          ruta_texto?: string
          sector_economico?: string
          seguro?: boolean
          sin_desglose_costos?: boolean
          subtotal?: number
          tarifa_id?: string | null
          tarifa_override?: NonNullable<Json>
          tarifas_informativas?: NonNullable<Json>
          tiempo_transito_dias?: number | null
          tipo?: Database["public"]["Enums"]["tipo_operacion"]
          tipo_aeronave?: string | null
          tipo_cambio_usd?: number | null
          tipo_carga?: string
          tipo_contenedor?: string | null
          tipo_documento?: string
          tipo_embarque?: string
          tipo_movimiento?: string
          tipo_peso?: string
          tipo_unidad?: string | null
          updated_at?: string
          validez_propuesta?: string | null
          valor_seguro_usd?: number
          vendedor_email?: string | null
          vendedor_id?: string | null
          version?: number
          version_aceptada?: number | null
          vigencia_desde?: string | null
          vigencia_dias?: number
          vigencia_hasta?: string | null
          volumen_m3?: number
        }
        Relationships: [
          {
            foreignKeyName: "cotizaciones_agente_id_fkey"
            columns: ["agente_id"]
            isOneToOne: false
            referencedRelation: "costeo_agentes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizaciones_almacenaje_tarifa_id_fkey"
            columns: ["almacenaje_tarifa_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizaciones_almacenaje_tarifa_id_fkey"
            columns: ["almacenaje_tarifa_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas_vigentes_v"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizaciones_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizaciones_duplicada_de_id_fkey"
            columns: ["duplicada_de_id"]
            isOneToOne: false
            referencedRelation: "cotizaciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizaciones_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizaciones_lcl_consolidador_id_fkey"
            columns: ["lcl_consolidador_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizaciones_naviera_id_fkey"
            columns: ["naviera_id"]
            isOneToOne: false
            referencedRelation: "navieras"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizaciones_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizaciones_pricing_solicitud_id_fkey"
            columns: ["pricing_solicitud_id"]
            isOneToOne: false
            referencedRelation: "crm_solicitudes_pricing"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizaciones_puerto_destino_id_fkey"
            columns: ["puerto_destino_id"]
            isOneToOne: false
            referencedRelation: "puertos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizaciones_puerto_origen_id_fkey"
            columns: ["puerto_origen_id"]
            isOneToOne: false
            referencedRelation: "puertos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizaciones_tarifa_id_fkey"
            columns: ["tarifa_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cotizaciones_tarifa_id_fkey"
            columns: ["tarifa_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas_vigentes_v"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_actividad_contacto: {
        Row: {
          actividad_id: string
          contacto_id: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          actividad_id: string
          contacto_id: string
          organization_id?: string
        }
        Update: {
          actividad_id?: string
          contacto_id?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_actividad_contacto_actividad_id_fkey"
            columns: ["actividad_id"]
            isOneToOne: false
            referencedRelation: "crm_actividades"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_actividad_contacto_contacto_id_fkey"
            columns: ["contacto_id"]
            isOneToOne: false
            referencedRelation: "crm_contactos"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_actividad_empresa: {
        Row: {
          actividad_id: string
          empresa_id: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          actividad_id: string
          empresa_id: string
          organization_id?: string
        }
        Update: {
          actividad_id?: string
          empresa_id?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_actividad_empresa_actividad_id_fkey"
            columns: ["actividad_id"]
            isOneToOne: false
            referencedRelation: "crm_actividades"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_actividad_empresa_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "crm_empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_actividades: {
        Row: {
          asunto: string
          contacto_efectivo: boolean
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          descripcion: string
          duracion_min: number | null
          entidad_id: string
          entidad_tipo: Database["public"]["Enums"]["crm_entidad_tipo"]
          fecha_completada: string | null
          fecha_programada: string | null
          id: string
          oportunidad_id: string | null
          organization_id: string
          responsable_email: string
          responsable_id: string | null
          resultado: string
          reunion_calificada: boolean
          tipo: Database["public"]["Enums"]["crm_actividad_tipo"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          asunto: string
          contacto_efectivo?: boolean
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          descripcion?: string
          duracion_min?: number | null
          entidad_id: string
          entidad_tipo: Database["public"]["Enums"]["crm_entidad_tipo"]
          fecha_completada?: string | null
          fecha_programada?: string | null
          id?: string
          oportunidad_id?: string | null
          organization_id?: string
          responsable_email?: string
          responsable_id?: string | null
          resultado?: string
          reunion_calificada?: boolean
          tipo: Database["public"]["Enums"]["crm_actividad_tipo"]
          updated_at?: string
        }
        Update: {
          asunto?: string
          contacto_efectivo?: boolean
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          descripcion?: string
          duracion_min?: number | null
          entidad_id?: string
          entidad_tipo?: Database["public"]["Enums"]["crm_entidad_tipo"]
          fecha_completada?: string | null
          fecha_programada?: string | null
          id?: string
          oportunidad_id?: string | null
          organization_id?: string
          responsable_email?: string
          responsable_id?: string | null
          resultado?: string
          reunion_calificada?: boolean
          tipo?: Database["public"]["Enums"]["crm_actividad_tipo"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_actividades_oportunidad_id_fkey"
            columns: ["oportunidad_id"]
            isOneToOne: false
            referencedRelation: "crm_oportunidades"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_broker_solicitudes: {
        Row: {
          broker_id: string
          created_at: string
          empresa_id: string
          estado: string
          id: string
          motivo: string | null
          organization_id: string
          relacion: string
          resuelto_at: string | null
          resuelto_por: string | null
          rol_contacto: string
          tiempo_cierre: string
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          created_at?: string
          empresa_id: string
          estado?: string
          id?: string
          motivo?: string | null
          organization_id: string
          relacion: string
          resuelto_at?: string | null
          resuelto_por?: string | null
          rol_contacto: string
          tiempo_cierre: string
        }
        Update: {
          broker_id?: string
          created_at?: string
          empresa_id?: string
          estado?: string
          id?: string
          motivo?: string | null
          organization_id?: string
          relacion?: string
          resuelto_at?: string | null
          resuelto_por?: string | null
          rol_contacto?: string
          tiempo_cierre?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_broker_solicitudes_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "crm_brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_broker_solicitudes_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "crm_empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_broker_solicitudes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_brokers: {
        Row: {
          activo: boolean
          comision_kam_pct: number | null
          comision_pct: number
          created_at: string
          created_by: string | null
          email: string
          id: string
          nombre: string
          organization_id: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          comision_kam_pct?: number | null
          comision_pct: number
          created_at?: string
          created_by?: string | null
          email: string
          id?: string
          nombre: string
          organization_id: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          activo?: boolean
          comision_kam_pct?: number | null
          comision_pct?: number
          created_at?: string
          created_by?: string | null
          email?: string
          id?: string
          nombre?: string
          organization_id?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_brokers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_comentarios_oportunidad: {
        Row: {
          autor_email: string
          autor_id: string
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          id: string
          oportunidad_id: string
          organization_id: string
          texto: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          autor_email?: string
          autor_id: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          oportunidad_id: string
          organization_id?: string
          texto: string
          updated_at?: string
        }
        Update: {
          autor_email?: string
          autor_id?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          oportunidad_id?: string
          organization_id?: string
          texto?: string
          updated_at?: string
        }
        Relationships: []
      }
      crm_contactos: {
        Row: {
          created_at: string
          created_by: string | null
          deleted_at: string | null
          email: string | null
          id: string
          lead_origen_id: string | null
          nombre: string
          organization_id: string
          puesto: string | null
          telefono: string | null
          telefono_fijo: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          email?: string | null
          id?: string
          lead_origen_id?: string | null
          nombre: string
          organization_id?: string
          puesto?: string | null
          telefono?: string | null
          telefono_fijo?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          email?: string | null
          id?: string
          lead_origen_id?: string | null
          nombre?: string
          organization_id?: string
          puesto?: string | null
          telefono?: string | null
          telefono_fijo?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      crm_cuotas_vendedor: {
        Row: {
          anio: number
          created_at: string
          cuota_monto: number
          id: string
          mes: number
          moneda: string
          organization_id: string
          updated_at: string
          vendedor_email: string
          vendedor_id: string
        }
        ComputedFields: never
        Insert: {
          anio: number
          created_at?: string
          cuota_monto?: number
          id?: string
          mes: number
          moneda?: string
          organization_id?: string
          updated_at?: string
          vendedor_email?: string
          vendedor_id: string
        }
        Update: {
          anio?: number
          created_at?: string
          cuota_monto?: number
          id?: string
          mes?: number
          moneda?: string
          organization_id?: string
          updated_at?: string
          vendedor_email?: string
          vendedor_id?: string
        }
        Relationships: []
      }
      crm_empresa_contacto: {
        Row: {
          contacto_id: string
          empresa_id: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          contacto_id: string
          empresa_id: string
          organization_id?: string
        }
        Update: {
          contacto_id?: string
          empresa_id?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_empresa_contacto_contacto_id_fkey"
            columns: ["contacto_id"]
            isOneToOne: false
            referencedRelation: "crm_contactos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_empresa_contacto_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "crm_empresas"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_empresas: {
        Row: {
          broker_id: string | null
          cliente_id: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          estado_crm: string
          id: string
          lead_origen_id: string | null
          nombre: string
          organization_id: string
          updated_at: string
          letra_empresa_crm: string | null
        }
        ComputedFields: "letra_empresa_crm"
        Insert: {
          broker_id?: string | null
          cliente_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          estado_crm?: string
          id?: string
          lead_origen_id?: string | null
          nombre: string
          organization_id?: string
          updated_at?: string
        }
        Update: {
          broker_id?: string | null
          cliente_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          estado_crm?: string
          id?: string
          lead_origen_id?: string | null
          nombre?: string
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_empresas_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "crm_brokers"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_etapa_criterios: {
        Row: {
          activo: boolean
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          etapa_id: string
          id: string
          nombre: string
          obligatorio: boolean
          orden: number
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          etapa_id: string
          id?: string
          nombre: string
          obligatorio?: boolean
          orden?: number
          organization_id?: string
          updated_at?: string
        }
        Update: {
          activo?: boolean
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          etapa_id?: string
          id?: string
          nombre?: string
          obligatorio?: boolean
          orden?: number
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_etapa_criterios_etapa_id_fkey"
            columns: ["etapa_id"]
            isOneToOne: false
            referencedRelation: "crm_etapas_pipeline"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_etapas_pipeline: {
        Row: {
          activa: boolean
          color: string
          crea_tarea_seguimiento: boolean
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          dias_seguimiento: number
          id: string
          nombre: string
          orden: number
          organization_id: string
          permite_cotizar: boolean
          probabilidad_default: number
          sla_dias: number | null
          tipo: Database["public"]["Enums"]["crm_etapa_tipo"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activa?: boolean
          color?: string
          crea_tarea_seguimiento?: boolean
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          dias_seguimiento?: number
          id?: string
          nombre: string
          orden?: number
          organization_id?: string
          permite_cotizar?: boolean
          probabilidad_default?: number
          sla_dias?: number | null
          tipo?: Database["public"]["Enums"]["crm_etapa_tipo"]
          updated_at?: string
        }
        Update: {
          activa?: boolean
          color?: string
          crea_tarea_seguimiento?: boolean
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          dias_seguimiento?: number
          id?: string
          nombre?: string
          orden?: number
          organization_id?: string
          permite_cotizar?: boolean
          probabilidad_default?: number
          sla_dias?: number | null
          tipo?: Database["public"]["Enums"]["crm_etapa_tipo"]
          updated_at?: string
        }
        Relationships: []
      }
      crm_historial_etapas: {
        Row: {
          created_at: string
          dias_en_etapa: number | null
          etapa_destino_id: string
          etapa_origen_id: string | null
          id: string
          motivo_perdida_anterior_id: string | null
          motivo_reapertura: string | null
          oportunidad_id: string
          organization_id: string
          usuario_email: string | null
          usuario_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dias_en_etapa?: number | null
          etapa_destino_id: string
          etapa_origen_id?: string | null
          id?: string
          motivo_perdida_anterior_id?: string | null
          motivo_reapertura?: string | null
          oportunidad_id: string
          organization_id: string
          usuario_email?: string | null
          usuario_id?: string | null
        }
        Update: {
          created_at?: string
          dias_en_etapa?: number | null
          etapa_destino_id?: string
          etapa_origen_id?: string | null
          id?: string
          motivo_perdida_anterior_id?: string | null
          motivo_reapertura?: string | null
          oportunidad_id?: string
          organization_id?: string
          usuario_email?: string | null
          usuario_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_historial_etapas_etapa_destino_id_fkey"
            columns: ["etapa_destino_id"]
            isOneToOne: false
            referencedRelation: "crm_etapas_pipeline"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_historial_etapas_etapa_origen_id_fkey"
            columns: ["etapa_origen_id"]
            isOneToOne: false
            referencedRelation: "crm_etapas_pipeline"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_historial_etapas_oportunidad_id_fkey"
            columns: ["oportunidad_id"]
            isOneToOne: false
            referencedRelation: "crm_oportunidades"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_leads: {
        Row: {
          aduana_puerto: string | null
          anios_establecida: number | null
          cargo_contacto: string | null
          ciudad: string
          cliente_convertido_id: string | null
          consecuencia: string | null
          contacto: string
          cp: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          destino: string | null
          direccion: string
          dolor_explicito: string | null
          email: string
          empresa: string
          entidad_federativa: string
          estado: Database["public"]["Enums"]["crm_lead_estado"]
          estatus_icp: string | null
          fecha_nutricion: string | null
          frecuencia: string | null
          fuente: Database["public"]["Enums"]["crm_lead_fuente"]
          id: string
          incoterm: string | null
          interes_modo: string
          mercancia: string | null
          motivo_nutricion: string | null
          notas: string
          oportunidad_convertida_id: string | null
          organization_id: string
          origen: string | null
          pais: string
          proveedor_actual: string | null
          rfc: string
          rutas: string | null
          score: number
          sector: string | null
          sitio_web: string | null
          telefono: string
          updated_at: string
          vendedor_email: string
          vendedor_id: string | null
          volumen: string | null
        }
        ComputedFields: never
        Insert: {
          aduana_puerto?: string | null
          anios_establecida?: number | null
          cargo_contacto?: string | null
          ciudad?: string
          cliente_convertido_id?: string | null
          consecuencia?: string | null
          contacto?: string
          cp?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          destino?: string | null
          direccion?: string
          dolor_explicito?: string | null
          email?: string
          empresa: string
          entidad_federativa?: string
          estado?: Database["public"]["Enums"]["crm_lead_estado"]
          estatus_icp?: string | null
          fecha_nutricion?: string | null
          frecuencia?: string | null
          fuente?: Database["public"]["Enums"]["crm_lead_fuente"]
          id?: string
          incoterm?: string | null
          interes_modo?: string
          mercancia?: string | null
          motivo_nutricion?: string | null
          notas?: string
          oportunidad_convertida_id?: string | null
          organization_id?: string
          origen?: string | null
          pais?: string
          proveedor_actual?: string | null
          rfc?: string
          rutas?: string | null
          score?: number
          sector?: string | null
          sitio_web?: string | null
          telefono?: string
          updated_at?: string
          vendedor_email?: string
          vendedor_id?: string | null
          volumen?: string | null
        }
        Update: {
          aduana_puerto?: string | null
          anios_establecida?: number | null
          cargo_contacto?: string | null
          ciudad?: string
          cliente_convertido_id?: string | null
          consecuencia?: string | null
          contacto?: string
          cp?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          destino?: string | null
          direccion?: string
          dolor_explicito?: string | null
          email?: string
          empresa?: string
          entidad_federativa?: string
          estado?: Database["public"]["Enums"]["crm_lead_estado"]
          estatus_icp?: string | null
          fecha_nutricion?: string | null
          frecuencia?: string | null
          fuente?: Database["public"]["Enums"]["crm_lead_fuente"]
          id?: string
          incoterm?: string | null
          interes_modo?: string
          mercancia?: string | null
          motivo_nutricion?: string | null
          notas?: string
          oportunidad_convertida_id?: string | null
          organization_id?: string
          origen?: string | null
          pais?: string
          proveedor_actual?: string | null
          rfc?: string
          rutas?: string | null
          score?: number
          sector?: string | null
          sitio_web?: string | null
          telefono?: string
          updated_at?: string
          vendedor_email?: string
          vendedor_id?: string | null
          volumen?: string | null
        }
        Relationships: []
      }
      crm_metas_actividad: {
        Row: {
          contactadas: number
          cotizaciones: number
          created_at: string
          icp_validados: number
          id: string
          organization_id: string
          periodo: string
          reuniones: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          contactadas?: number
          cotizaciones?: number
          created_at?: string
          icp_validados?: number
          id?: string
          organization_id: string
          periodo: string
          reuniones?: number
          updated_at?: string
        }
        Update: {
          contactadas?: number
          cotizaciones?: number
          created_at?: string
          icp_validados?: number
          id?: string
          organization_id?: string
          periodo?: string
          reuniones?: number
          updated_at?: string
        }
        Relationships: []
      }
      crm_motivos_perdida: {
        Row: {
          activa: boolean
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          id: string
          nombre: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          activa?: boolean
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          nombre: string
          organization_id?: string
        }
        Update: {
          activa?: boolean
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          nombre?: string
          organization_id?: string
        }
        Relationships: []
      }
      crm_notificaciones: {
        Row: {
          created_at: string
          id: string
          leida_at: string | null
          link: string | null
          mensaje: string
          organization_id: string
          tipo: string
          titulo: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          leida_at?: string | null
          link?: string | null
          mensaje?: string
          organization_id?: string
          tipo: string
          titulo: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          leida_at?: string | null
          link?: string | null
          mensaje?: string
          organization_id?: string
          tipo?: string
          titulo?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      crm_oportunidad_contacto: {
        Row: {
          contacto_id: string
          oportunidad_id: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          contacto_id: string
          oportunidad_id: string
          organization_id?: string
        }
        Update: {
          contacto_id?: string
          oportunidad_id?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_oportunidad_contacto_contacto_id_fkey"
            columns: ["contacto_id"]
            isOneToOne: false
            referencedRelation: "crm_contactos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_oportunidad_contacto_oportunidad_id_fkey"
            columns: ["oportunidad_id"]
            isOneToOne: false
            referencedRelation: "crm_oportunidades"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_oportunidad_criterios: {
        Row: {
          created_at: string
          criterio_id: string
          cumplido_at: string
          cumplido_por: string | null
          id: string
          oportunidad_id: string
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          criterio_id: string
          cumplido_at?: string
          cumplido_por?: string | null
          id?: string
          oportunidad_id: string
          organization_id?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          criterio_id?: string
          cumplido_at?: string
          cumplido_por?: string | null
          id?: string
          oportunidad_id?: string
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_oportunidad_criterios_criterio_id_fkey"
            columns: ["criterio_id"]
            isOneToOne: false
            referencedRelation: "crm_etapa_criterios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_oportunidad_criterios_oportunidad_id_fkey"
            columns: ["oportunidad_id"]
            isOneToOne: false
            referencedRelation: "crm_oportunidades"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_oportunidad_empresa: {
        Row: {
          empresa_id: string
          oportunidad_id: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          empresa_id: string
          oportunidad_id: string
          organization_id?: string
        }
        Update: {
          empresa_id?: string
          oportunidad_id?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_oportunidad_empresa_empresa_id_fkey"
            columns: ["empresa_id"]
            isOneToOne: false
            referencedRelation: "crm_empresas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_oportunidad_empresa_oportunidad_id_fkey"
            columns: ["oportunidad_id"]
            isOneToOne: false
            referencedRelation: "crm_oportunidades"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_oportunidades: {
        Row: {
          aduana_puerto: string | null
          cliente_id: string | null
          cliente_nombre: string
          compromiso_nota: string | null
          cotizacion_ganadora_id: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          destino: string
          dolor_explicito: string | null
          embarque_ganador_id: string | null
          etapa_desde_at: string | null
          etapa_id: string
          fecha_cierre_real: string | null
          fecha_estimada_cierre: string | null
          fecha_meta_cierre: string | null
          frecuencia: string | null
          id: string
          incoterm: string | null
          lead_id: string | null
          margen_autorizado_at: string | null
          margen_autorizado_por: string | null
          margen_pct: number | null
          mercancia: string | null
          modo: string
          moneda: string
          monto_estimado: number
          monto_meta: number | null
          motivo_perdida_id: string | null
          motivo_reapertura: string | null
          nombre: string
          notas: string
          organization_id: string
          origen: string
          probabilidad: number
          proveedor_actual: string | null
          puerto_destino_id: string | null
          puerto_origen_id: string | null
          riesgos_objeciones: string | null
          rutas: string | null
          sector: string | null
          tipo_carga: string
          ultimo_movimiento_at: string | null
          updated_at: string
          valor_real: number | null
          vendedor_email: string
          vendedor_id: string | null
          volumen: string | null
          letra_oportunidad_crm: string | null
        }
        ComputedFields: "letra_oportunidad_crm"
        Insert: {
          aduana_puerto?: string | null
          cliente_id?: string | null
          cliente_nombre?: string
          compromiso_nota?: string | null
          cotizacion_ganadora_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          destino?: string
          dolor_explicito?: string | null
          embarque_ganador_id?: string | null
          etapa_desde_at?: string | null
          etapa_id: string
          fecha_cierre_real?: string | null
          fecha_estimada_cierre?: string | null
          fecha_meta_cierre?: string | null
          frecuencia?: string | null
          id?: string
          incoterm?: string | null
          lead_id?: string | null
          margen_autorizado_at?: string | null
          margen_autorizado_por?: string | null
          margen_pct?: number | null
          mercancia?: string | null
          modo?: string
          moneda?: string
          monto_estimado?: number
          monto_meta?: number | null
          motivo_perdida_id?: string | null
          motivo_reapertura?: string | null
          nombre: string
          notas?: string
          organization_id?: string
          origen?: string
          probabilidad?: number
          proveedor_actual?: string | null
          puerto_destino_id?: string | null
          puerto_origen_id?: string | null
          riesgos_objeciones?: string | null
          rutas?: string | null
          sector?: string | null
          tipo_carga?: string
          ultimo_movimiento_at?: string | null
          updated_at?: string
          valor_real?: number | null
          vendedor_email?: string
          vendedor_id?: string | null
          volumen?: string | null
        }
        Update: {
          aduana_puerto?: string | null
          cliente_id?: string | null
          cliente_nombre?: string
          compromiso_nota?: string | null
          cotizacion_ganadora_id?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          destino?: string
          dolor_explicito?: string | null
          embarque_ganador_id?: string | null
          etapa_desde_at?: string | null
          etapa_id?: string
          fecha_cierre_real?: string | null
          fecha_estimada_cierre?: string | null
          fecha_meta_cierre?: string | null
          frecuencia?: string | null
          id?: string
          incoterm?: string | null
          lead_id?: string | null
          margen_autorizado_at?: string | null
          margen_autorizado_por?: string | null
          margen_pct?: number | null
          mercancia?: string | null
          modo?: string
          moneda?: string
          monto_estimado?: number
          monto_meta?: number | null
          motivo_perdida_id?: string | null
          motivo_reapertura?: string | null
          nombre?: string
          notas?: string
          organization_id?: string
          origen?: string
          probabilidad?: number
          proveedor_actual?: string | null
          puerto_destino_id?: string | null
          puerto_origen_id?: string | null
          riesgos_objeciones?: string | null
          rutas?: string | null
          sector?: string | null
          tipo_carga?: string
          ultimo_movimiento_at?: string | null
          updated_at?: string
          valor_real?: number | null
          vendedor_email?: string
          vendedor_id?: string | null
          volumen?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_oportunidades_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_oportunidades_etapa_id_fkey"
            columns: ["etapa_id"]
            isOneToOne: false
            referencedRelation: "crm_etapas_pipeline"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_oportunidades_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "crm_leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_oportunidades_motivo_perdida_id_fkey"
            columns: ["motivo_perdida_id"]
            isOneToOne: false
            referencedRelation: "crm_motivos_perdida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_oportunidades_puerto_destino_id_fkey"
            columns: ["puerto_destino_id"]
            isOneToOne: false
            referencedRelation: "puertos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_oportunidades_puerto_origen_id_fkey"
            columns: ["puerto_origen_id"]
            isOneToOne: false
            referencedRelation: "puertos"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_plantillas_mensaje: {
        Row: {
          activa: boolean
          asunto: string
          canal: string
          created_at: string
          cuerpo: string
          deleted_at: string | null
          deleted_by: string | null
          id: string
          nombre: string
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activa?: boolean
          asunto?: string
          canal: string
          created_at?: string
          cuerpo?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          nombre: string
          organization_id?: string
          updated_at?: string
        }
        Update: {
          activa?: boolean
          asunto?: string
          canal?: string
          created_at?: string
          cuerpo?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          nombre?: string
          organization_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      crm_presupuesto_mensual: {
        Row: {
          anio: number
          created_at: string
          id: string
          mes: number
          moneda: Database["public"]["Enums"]["moneda"]
          monto: number
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          anio: number
          created_at?: string
          id?: string
          mes: number
          moneda?: Database["public"]["Enums"]["moneda"]
          monto?: number
          organization_id: string
          updated_at?: string
        }
        Update: {
          anio?: number
          created_at?: string
          id?: string
          mes?: number
          moneda?: Database["public"]["Enums"]["moneda"]
          monto?: number
          organization_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      crm_pricing_modos_ejecutivo: {
        Row: {
          created_at: string
          id: string
          modo: string
          organization_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          modo: string
          organization_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          modo?: string
          organization_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_pricing_modos_ejecutivo_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_pricing_opciones: {
        Row: {
          agente: string | null
          carta_garantia: boolean | null
          created_at: string
          created_by: string | null
          id: string
          naviera_id: string | null
          of_moneda: string | null
          of_tarifa: number | null
          of_unidad: string | null
          orden: number
          organization_id: string
          origen_moneda: string | null
          origen_tarifa: number | null
          origen_unidad: string | null
          otros_concepto: string | null
          otros_moneda: string | null
          otros_tarifa: number | null
          otros_unidad: string | null
          recoleccion_moneda: string | null
          recoleccion_tarifa: number | null
          recoleccion_unidad: string | null
          ruta: string | null
          solicitud_id: string
          tarifa_id: string | null
          transito: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agente?: string | null
          carta_garantia?: boolean | null
          created_at?: string
          created_by?: string | null
          id?: string
          naviera_id?: string | null
          of_moneda?: string | null
          of_tarifa?: number | null
          of_unidad?: string | null
          orden?: number
          organization_id: string
          origen_moneda?: string | null
          origen_tarifa?: number | null
          origen_unidad?: string | null
          otros_concepto?: string | null
          otros_moneda?: string | null
          otros_tarifa?: number | null
          otros_unidad?: string | null
          recoleccion_moneda?: string | null
          recoleccion_tarifa?: number | null
          recoleccion_unidad?: string | null
          ruta?: string | null
          solicitud_id: string
          tarifa_id?: string | null
          transito?: string | null
          updated_at?: string
        }
        Update: {
          agente?: string | null
          carta_garantia?: boolean | null
          created_at?: string
          created_by?: string | null
          id?: string
          naviera_id?: string | null
          of_moneda?: string | null
          of_tarifa?: number | null
          of_unidad?: string | null
          orden?: number
          organization_id?: string
          origen_moneda?: string | null
          origen_tarifa?: number | null
          origen_unidad?: string | null
          otros_concepto?: string | null
          otros_moneda?: string | null
          otros_tarifa?: number | null
          otros_unidad?: string | null
          recoleccion_moneda?: string | null
          recoleccion_tarifa?: number | null
          recoleccion_unidad?: string | null
          ruta?: string | null
          solicitud_id?: string
          tarifa_id?: string | null
          transito?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_pricing_opciones_naviera_id_fkey"
            columns: ["naviera_id"]
            isOneToOne: false
            referencedRelation: "navieras"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_pricing_opciones_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_pricing_opciones_solicitud_id_fkey"
            columns: ["solicitud_id"]
            isOneToOne: false
            referencedRelation: "crm_solicitudes_pricing"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_pricing_opciones_tarifa_id_fkey"
            columns: ["tarifa_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_pricing_opciones_tarifa_id_fkey"
            columns: ["tarifa_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas_vigentes_v"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_pricing_opciones_versiones: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          motivo: string
          opciones: NonNullable<Json>
          organization_id: string
          respondida_at: string | null
          solicitud_id: string
          tarifas: NonNullable<Json>
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          motivo: string
          opciones?: NonNullable<Json>
          organization_id: string
          respondida_at?: string | null
          solicitud_id: string
          tarifas?: NonNullable<Json>
          version: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          motivo?: string
          opciones?: NonNullable<Json>
          organization_id?: string
          respondida_at?: string | null
          solicitud_id?: string
          tarifas?: NonNullable<Json>
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "crm_pricing_opciones_versiones_solicitud_id_fkey"
            columns: ["solicitud_id"]
            isOneToOne: false
            referencedRelation: "crm_solicitudes_pricing"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_propiedad_opciones: {
        Row: {
          archivada: boolean
          created_at: string
          etiqueta: string
          id: string
          orden: number
          propiedad_id: string
          reemplaza_a: string | null
        }
        ComputedFields: never
        Insert: {
          archivada?: boolean
          created_at?: string
          etiqueta: string
          id?: string
          orden?: number
          propiedad_id: string
          reemplaza_a?: string | null
        }
        Update: {
          archivada?: boolean
          created_at?: string
          etiqueta?: string
          id?: string
          orden?: number
          propiedad_id?: string
          reemplaza_a?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_propiedad_opciones_propiedad_id_fkey"
            columns: ["propiedad_id"]
            isOneToOne: false
            referencedRelation: "crm_propiedades"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_propiedad_opciones_reemplaza_a_fkey"
            columns: ["reemplaza_a"]
            isOneToOne: false
            referencedRelation: "crm_propiedad_opciones"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_propiedades: {
        Row: {
          archivada: boolean
          clave: string
          created_at: string
          etiqueta: string
          id: string
          objeto: string
          obligatoria: boolean
          orden: number
          tipo: string
        }
        ComputedFields: never
        Insert: {
          archivada?: boolean
          clave: string
          created_at?: string
          etiqueta: string
          id?: string
          objeto: string
          obligatoria?: boolean
          orden?: number
          tipo: string
        }
        Update: {
          archivada?: boolean
          clave?: string
          created_at?: string
          etiqueta?: string
          id?: string
          objeto?: string
          obligatoria?: boolean
          orden?: number
          tipo?: string
        }
        Relationships: []
      }
      crm_reportes: {
        Row: {
          agrupacion: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          filtro: NonNullable<Json>
          id: string
          medida: string
          nombre: string
          objeto: string
          organization_id: string
          posicion: number
          tablero_id: string
          tipo_grafica: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agrupacion: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          filtro?: NonNullable<Json>
          id?: string
          medida?: string
          nombre: string
          objeto: string
          organization_id?: string
          posicion?: number
          tablero_id: string
          tipo_grafica?: string
          updated_at?: string
        }
        Update: {
          agrupacion?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          filtro?: NonNullable<Json>
          id?: string
          medida?: string
          nombre?: string
          objeto?: string
          organization_id?: string
          posicion?: number
          tablero_id?: string
          tipo_grafica?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_reportes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_reportes_tablero_id_fkey"
            columns: ["tablero_id"]
            isOneToOne: false
            referencedRelation: "crm_tableros"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_scoring_cortes: {
        Row: {
          created_at: string
          min_a: number
          min_b: number
          objeto: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          min_a: number
          min_b: number
          objeto: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          min_a?: number
          min_b?: number
          objeto?: string
          updated_at?: string
        }
        Relationships: []
      }
      crm_scoring_reglas: {
        Row: {
          activa: boolean
          created_at: string
          criterio: string
          fuente: string
          id: string
          max: number | null
          min: number | null
          objeto: string
          opcion_id: string | null
          orden: number
          propiedad_id: string | null
          puntos: number
          updated_at: string
          valor_texto: string | null
        }
        ComputedFields: never
        Insert: {
          activa?: boolean
          created_at?: string
          criterio: string
          fuente: string
          id?: string
          max?: number | null
          min?: number | null
          objeto: string
          opcion_id?: string | null
          orden?: number
          propiedad_id?: string | null
          puntos: number
          updated_at?: string
          valor_texto?: string | null
        }
        Update: {
          activa?: boolean
          created_at?: string
          criterio?: string
          fuente?: string
          id?: string
          max?: number | null
          min?: number | null
          objeto?: string
          opcion_id?: string | null
          orden?: number
          propiedad_id?: string | null
          puntos?: number
          updated_at?: string
          valor_texto?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_scoring_reglas_opcion_id_fkey"
            columns: ["opcion_id"]
            isOneToOne: false
            referencedRelation: "crm_propiedad_opciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_scoring_reglas_propiedad_id_fkey"
            columns: ["propiedad_id"]
            isOneToOne: false
            referencedRelation: "crm_propiedades"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_solicitudes_pricing: {
        Row: {
          almacenaje_cantidad: number | null
          almacenaje_fecha_ingreso: string | null
          almacenaje_fecha_salida: string | null
          almacenaje_notas: string | null
          arrastre_puerto: string | null
          asignada_a: string | null
          aviso_80_at: string | null
          aviso_vencida_at: string | null
          baterias_litio: boolean | null
          cantidad: number | null
          cliente: string | null
          commodity: string | null
          complejidad: string
          complejidad_motivo: string | null
          container_size: string | null
          created_at: string
          created_by: string | null
          cruce_fronterizo: boolean | null
          deleted_at: string | null
          delivery: string | null
          destino: string | null
          destino_cp: string | null
          dimensiones: string | null
          enviada_at: string | null
          estado: string
          estibable: boolean | null
          fecha: string
          fecha_tentativa_carga: string | null
          folio: string
          id: string
          imo: boolean | null
          imo_clase: string | null
          imo_un: string | null
          in_bond: boolean | null
          incluye_almacenaje: boolean
          incoterm: string | null
          info_motivo: string | null
          known_shipper: boolean | null
          modalidad_negocio: string | null
          motivo_perdida_id: string | null
          motivo_sin_opcion: string | null
          notas: string | null
          oportunidad_id: string
          organization_id: string
          origen: string | null
          origen_cp: string | null
          paradas: string[] | null
          pausada_at: string | null
          perdida_at: string | null
          perdida_nota: string | null
          perdida_por: string | null
          peso: string | null
          plazo_motivo: string | null
          pod: string | null
          pol: string | null
          recotizada_at: string | null
          respondida_at: string | null
          retorno_vacio: boolean | null
          sector_economico: string | null
          servicio: string | null
          sobrepeso: boolean | null
          solicitante_id: string
          submodalidad: string | null
          tarifa_tarifario_id: string | null
          tarimas: number | null
          tipo_aeronave: string | null
          tipo_carga: string | null
          tipo_operacion: string | null
          tipo_solicitud: string | null
          tipo_unidad: string | null
          unidad_medida: string | null
          updated_at: string
          vence_at: string | null
          version: number
          volumen_cbm: number | null
          estado_bandeja_pricing: string | null
        }
        ComputedFields: "estado_bandeja_pricing"
        Insert: {
          almacenaje_cantidad?: number | null
          almacenaje_fecha_ingreso?: string | null
          almacenaje_fecha_salida?: string | null
          almacenaje_notas?: string | null
          arrastre_puerto?: string | null
          asignada_a?: string | null
          aviso_80_at?: string | null
          aviso_vencida_at?: string | null
          baterias_litio?: boolean | null
          cantidad?: number | null
          cliente?: string | null
          commodity?: string | null
          complejidad?: string
          complejidad_motivo?: string | null
          container_size?: string | null
          created_at?: string
          created_by?: string | null
          cruce_fronterizo?: boolean | null
          deleted_at?: string | null
          delivery?: string | null
          destino?: string | null
          destino_cp?: string | null
          dimensiones?: string | null
          enviada_at?: string | null
          estado?: string
          estibable?: boolean | null
          fecha?: string
          fecha_tentativa_carga?: string | null
          folio: string
          id?: string
          imo?: boolean | null
          imo_clase?: string | null
          imo_un?: string | null
          in_bond?: boolean | null
          incluye_almacenaje?: boolean
          incoterm?: string | null
          info_motivo?: string | null
          known_shipper?: boolean | null
          modalidad_negocio?: string | null
          motivo_perdida_id?: string | null
          motivo_sin_opcion?: string | null
          notas?: string | null
          oportunidad_id: string
          organization_id: string
          origen?: string | null
          origen_cp?: string | null
          paradas?: string[] | null
          pausada_at?: string | null
          perdida_at?: string | null
          perdida_nota?: string | null
          perdida_por?: string | null
          peso?: string | null
          plazo_motivo?: string | null
          pod?: string | null
          pol?: string | null
          recotizada_at?: string | null
          respondida_at?: string | null
          retorno_vacio?: boolean | null
          sector_economico?: string | null
          servicio?: string | null
          sobrepeso?: boolean | null
          solicitante_id: string
          submodalidad?: string | null
          tarifa_tarifario_id?: string | null
          tarimas?: number | null
          tipo_aeronave?: string | null
          tipo_carga?: string | null
          tipo_operacion?: string | null
          tipo_solicitud?: string | null
          tipo_unidad?: string | null
          unidad_medida?: string | null
          updated_at?: string
          vence_at?: string | null
          version?: number
          volumen_cbm?: number | null
        }
        Update: {
          almacenaje_cantidad?: number | null
          almacenaje_fecha_ingreso?: string | null
          almacenaje_fecha_salida?: string | null
          almacenaje_notas?: string | null
          arrastre_puerto?: string | null
          asignada_a?: string | null
          aviso_80_at?: string | null
          aviso_vencida_at?: string | null
          baterias_litio?: boolean | null
          cantidad?: number | null
          cliente?: string | null
          commodity?: string | null
          complejidad?: string
          complejidad_motivo?: string | null
          container_size?: string | null
          created_at?: string
          created_by?: string | null
          cruce_fronterizo?: boolean | null
          deleted_at?: string | null
          delivery?: string | null
          destino?: string | null
          destino_cp?: string | null
          dimensiones?: string | null
          enviada_at?: string | null
          estado?: string
          estibable?: boolean | null
          fecha?: string
          fecha_tentativa_carga?: string | null
          folio?: string
          id?: string
          imo?: boolean | null
          imo_clase?: string | null
          imo_un?: string | null
          in_bond?: boolean | null
          incluye_almacenaje?: boolean
          incoterm?: string | null
          info_motivo?: string | null
          known_shipper?: boolean | null
          modalidad_negocio?: string | null
          motivo_perdida_id?: string | null
          motivo_sin_opcion?: string | null
          notas?: string | null
          oportunidad_id?: string
          organization_id?: string
          origen?: string | null
          origen_cp?: string | null
          paradas?: string[] | null
          pausada_at?: string | null
          perdida_at?: string | null
          perdida_nota?: string | null
          perdida_por?: string | null
          peso?: string | null
          plazo_motivo?: string | null
          pod?: string | null
          pol?: string | null
          recotizada_at?: string | null
          respondida_at?: string | null
          retorno_vacio?: boolean | null
          sector_economico?: string | null
          servicio?: string | null
          sobrepeso?: boolean | null
          solicitante_id?: string
          submodalidad?: string | null
          tarifa_tarifario_id?: string | null
          tarimas?: number | null
          tipo_aeronave?: string | null
          tipo_carga?: string | null
          tipo_operacion?: string | null
          tipo_solicitud?: string | null
          tipo_unidad?: string | null
          unidad_medida?: string | null
          updated_at?: string
          vence_at?: string | null
          version?: number
          volumen_cbm?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_solicitudes_pricing_motivo_perdida_id_fkey"
            columns: ["motivo_perdida_id"]
            isOneToOne: false
            referencedRelation: "crm_motivos_perdida"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_solicitudes_pricing_oportunidad_id_fkey"
            columns: ["oportunidad_id"]
            isOneToOne: false
            referencedRelation: "crm_oportunidades"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_solicitudes_pricing_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_solicitudes_pricing_tarifa_tarifario_id_fkey"
            columns: ["tarifa_tarifario_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_solicitudes_pricing_tarifa_tarifario_id_fkey"
            columns: ["tarifa_tarifario_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas_vigentes_v"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_tableros: {
        Row: {
          created_at: string
          created_by: string | null
          deleted_at: string | null
          id: string
          nombre: string
          orden: number
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          nombre: string
          orden?: number
          organization_id?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          id?: string
          nombre?: string
          orden?: number
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_tableros_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_valores: {
        Row: {
          id: string
          opcion_ids: string[] | null
          organization_id: string
          propiedad_id: string
          registro_id: string
          updated_at: string
          valor_fecha: string | null
          valor_numero: number | null
          valor_texto: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          opcion_ids?: string[] | null
          organization_id?: string
          propiedad_id: string
          registro_id: string
          updated_at?: string
          valor_fecha?: string | null
          valor_numero?: number | null
          valor_texto?: string | null
        }
        Update: {
          id?: string
          opcion_ids?: string[] | null
          organization_id?: string
          propiedad_id?: string
          registro_id?: string
          updated_at?: string
          valor_fecha?: string | null
          valor_numero?: number | null
          valor_texto?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_valores_propiedad_id_fkey"
            columns: ["propiedad_id"]
            isOneToOne: false
            referencedRelation: "crm_propiedades"
            referencedColumns: ["id"]
          },
        ]
      }
      cron_locks: {
        Row: {
          key: string
          locked_at: string
          owner: string | null
        }
        ComputedFields: never
        Insert: {
          key: string
          locked_at?: string
          owner?: string | null
        }
        Update: {
          key?: string
          locked_at?: string
          owner?: string | null
        }
        Relationships: []
      }
      cuentas_bancarias: {
        Row: {
          activa: boolean
          alias: string
          banco: string
          clabe: string
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          fecha_saldo_inicial: string
          id: string
          moneda: Database["public"]["Enums"]["moneda"]
          notas: string
          numero_cuenta: string
          organization_id: string
          saldo_inicial: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activa?: boolean
          alias: string
          banco?: string
          clabe?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          fecha_saldo_inicial?: string
          id?: string
          moneda?: Database["public"]["Enums"]["moneda"]
          notas?: string
          numero_cuenta?: string
          organization_id?: string
          saldo_inicial?: number
          updated_at?: string
        }
        Update: {
          activa?: boolean
          alias?: string
          banco?: string
          clabe?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          fecha_saldo_inicial?: string
          id?: string
          moneda?: Database["public"]["Enums"]["moneda"]
          notas?: string
          numero_cuenta?: string
          organization_id?: string
          saldo_inicial?: number
          updated_at?: string
        }
        Relationships: []
      }
      cxc_aperturas: {
        Row: {
          conciliado_en: string
          conciliado_por: string
          desde: string
          evidencia: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          conciliado_en?: string
          conciliado_por: string
          desde: string
          evidencia: string
          organization_id: string
        }
        Update: {
          conciliado_en?: string
          conciliado_por?: string
          desde?: string
          evidencia?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cxc_aperturas_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      cxc_cfdi_externo: {
        Row: {
          autor: string
          contenido: string
          creado: string
          factura_id: string
          fuente: string
          huella: string
          id: string
          organization_id: string
          pago_id: string | null
          resumen: NonNullable<Json>
          tipo: string
          uuid_cfdi: string
        }
        ComputedFields: never
        Insert: {
          autor: string
          contenido: string
          creado?: string
          factura_id: string
          fuente: string
          huella: string
          id?: string
          organization_id: string
          pago_id?: string | null
          resumen: NonNullable<Json>
          tipo: string
          uuid_cfdi: string
        }
        Update: {
          autor?: string
          contenido?: string
          creado?: string
          factura_id?: string
          fuente?: string
          huella?: string
          id?: string
          organization_id?: string
          pago_id?: string | null
          resumen?: NonNullable<Json>
          tipo?: string
          uuid_cfdi?: string
        }
        Relationships: [
          {
            foreignKeyName: "cxc_cfdi_externo_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cxc_cfdi_externo_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cxc_cfdi_externo_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "pagos_factura"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cxc_cfdi_externo_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_rep_pendientes"
            referencedColumns: ["pago_id"]
          },
          {
            foreignKeyName: "cxc_cfdi_externo_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "v_reps_historico"
            referencedColumns: ["id"]
          },
        ]
      }
      cxc_cortes: {
        Row: {
          conciliado_en: string
          conciliado_por: string
          datos: NonNullable<Json>
          evidencia: string
          fecha: string
          fingerprint: string
          id: string
          organization_id: string
          reabierto_en: string | null
          revision: number
        }
        ComputedFields: never
        Insert: {
          conciliado_en?: string
          conciliado_por: string
          datos: NonNullable<Json>
          evidencia: string
          fecha: string
          fingerprint: string
          id: string
          organization_id: string
          reabierto_en?: string | null
          revision: number
        }
        Update: {
          conciliado_en?: string
          conciliado_por?: string
          datos?: NonNullable<Json>
          evidencia?: string
          fecha?: string
          fingerprint?: string
          id?: string
          organization_id?: string
          reabierto_en?: string | null
          revision?: number
        }
        Relationships: [
          {
            foreignKeyName: "cxc_cortes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "cxc_aperturas"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      cxc_cotejo_externo: {
        Row: {
          autor: string
          completo: boolean
          corte: string
          creado: string
          desde: string
          documento: string
          id: string
          nota: string | null
          organization_id: string
          pendientes: boolean
          revision: string
          soporte: string
        }
        ComputedFields: never
        Insert: {
          autor: string
          completo: boolean
          corte: string
          creado?: string
          desde: string
          documento: string
          id?: string
          nota?: string | null
          organization_id: string
          pendientes: boolean
          revision: string
          soporte: string
        }
        Update: {
          autor?: string
          completo?: boolean
          corte?: string
          creado?: string
          desde?: string
          documento?: string
          id?: string
          nota?: string | null
          organization_id?: string
          pendientes?: boolean
          revision?: string
          soporte?: string
        }
        Relationships: [
          {
            foreignKeyName: "cxc_cotejo_externo_nota_fkey"
            columns: ["nota"]
            isOneToOne: true
            referencedRelation: "factura_notas_credito"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cxc_cotejo_externo_organization_id_documento_fkey"
            columns: ["organization_id", "documento"]
            isOneToOne: false
            referencedRelation: "cxc_cfdi_externo"
            referencedColumns: ["organization_id", "id"]
          },
          {
            foreignKeyName: "cxc_cotejo_externo_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      cxc_versiones: {
        Row: {
          datos: Json | null
          factura_id: string
          fecha_efectiva: string
          fuente: string
          fuente_id: string
          id: number
          organization_id: string
          registrada_en: string
        }
        ComputedFields: never
        Insert: {
          datos?: Json | null
          factura_id: string
          fecha_efectiva: string
          fuente: string
          fuente_id: string
          id?: never
          organization_id: string
          registrada_en?: string
        }
        Update: {
          datos?: Json | null
          factura_id?: string
          fecha_efectiva?: string
          fuente?: string
          fuente_id?: string
          id?: never
          organization_id?: string
          registrada_en?: string
        }
        Relationships: [
          {
            foreignKeyName: "cxc_versiones_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "cxc_aperturas"
            referencedColumns: ["organization_id"]
          },
        ]
      }
      demo_leads: {
        Row: {
          created_at: string
          email: string
          empresa: string
          id: string
          landing_path: string | null
          nombre: string
          referrer: string | null
          telefono_e164: string
          user_agent: string | null
          utm_campaign: string | null
          utm_content: string | null
          utm_medium: string | null
          utm_source: string | null
          utm_term: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          empresa: string
          id?: string
          landing_path?: string | null
          nombre: string
          referrer?: string | null
          telefono_e164: string
          user_agent?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          empresa?: string
          id?: string
          landing_path?: string | null
          nombre?: string
          referrer?: string | null
          telefono_e164?: string
          user_agent?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
        }
        Relationships: []
      }
      demo_seed_state: {
        Row: {
          id: boolean
          last_seeded_at: string
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          last_seeded_at?: string
        }
        Update: {
          id?: boolean
          last_seeded_at?: string
        }
        Relationships: []
      }
      documentos_embarque: {
        Row: {
          archivo: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          embarque_id: string
          estado: Database["public"]["Enums"]["estado_documento"]
          id: string
          nombre: string
          notas: string | null
          organization_id: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          archivo?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          embarque_id: string
          estado?: Database["public"]["Enums"]["estado_documento"]
          id?: string
          nombre: string
          notas?: string | null
          organization_id?: string
          updated_at?: string | null
        }
        Update: {
          archivo?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          embarque_id?: string
          estado?: Database["public"]["Enums"]["estado_documento"]
          id?: string
          nombre?: string
          notas?: string | null
          organization_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "documentos_embarque_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documentos_embarque_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      email_send_log: {
        Row: {
          created_at: string
          error_message: string | null
          id: string
          intentos: number
          message_id: string | null
          metadata: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          id?: string
          intentos?: number
          message_id?: string | null
          metadata?: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          id?: string
          intentos?: number
          message_id?: string | null
          metadata?: Json | null
          recipient_email?: string
          status?: string
          template_name?: string
        }
        Relationships: []
      }
      email_send_state: {
        Row: {
          auth_email_ttl_minutes: number
          batch_size: number
          id: number
          retry_after_until: string | null
          send_delay_ms: number
          transactional_email_ttl_minutes: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Update: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Relationships: []
      }
      email_unsubscribe_tokens: {
        Row: {
          created_at: string
          email: string
          id: string
          token: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          token: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          token?: string
          used_at?: string | null
        }
        Relationships: []
      }
      embarque_consolidaciones: {
        Row: {
          actor: string
          antes: NonNullable<Json>
          complementaria: boolean
          creado: string
          destino: string
          motivo_documental: string | null
          organization_id: string
          origen: string
          solicitud: string | null
        }
        ComputedFields: never
        Insert: {
          actor: string
          antes: NonNullable<Json>
          complementaria?: boolean
          creado?: string
          destino: string
          motivo_documental?: string | null
          organization_id: string
          origen: string
          solicitud?: string | null
        }
        Update: {
          actor?: string
          antes?: NonNullable<Json>
          complementaria?: boolean
          creado?: string
          destino?: string
          motivo_documental?: string | null
          organization_id?: string
          origen?: string
          solicitud?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "embarque_consolidaciones_destino_fkey"
            columns: ["destino"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarque_consolidaciones_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarque_consolidaciones_origen_fkey"
            columns: ["origen"]
            isOneToOne: true
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarque_consolidaciones_solicitud_fkey"
            columns: ["solicitud"]
            isOneToOne: true
            referencedRelation: "mcp_solicitudes"
            referencedColumns: ["id"]
          },
        ]
      }
      embarque_contenedores: {
        Row: {
          bl_house: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          dias_libres_override: number | null
          embarque_id: string
          fecha_descarga: string | null
          fecha_devolucion: string | null
          id: string
          numero_contenedor: string
          orden: number
          organization_id: string
          peso_kg: number
          piezas: number
          tipo_contenedor: string
          updated_at: string
          volumen_m3: number
        }
        ComputedFields: never
        Insert: {
          bl_house?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          dias_libres_override?: number | null
          embarque_id: string
          fecha_descarga?: string | null
          fecha_devolucion?: string | null
          id?: string
          numero_contenedor?: string
          orden?: number
          organization_id?: string
          peso_kg?: number
          piezas?: number
          tipo_contenedor?: string
          updated_at?: string
          volumen_m3?: number
        }
        Update: {
          bl_house?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          dias_libres_override?: number | null
          embarque_id?: string
          fecha_descarga?: string | null
          fecha_devolucion?: string | null
          id?: string
          numero_contenedor?: string
          orden?: number
          organization_id?: string
          peso_kg?: number
          piezas?: number
          tipo_contenedor?: string
          updated_at?: string
          volumen_m3?: number
        }
        Relationships: [
          {
            foreignKeyName: "embarque_contenedores_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
        ]
      }
      embarque_facturas_entrantes: {
        Row: {
          archivo_hash: string
          archivo_path: string
          capturado_por: string | null
          created_at: string
          deleted_at: string | null
          embarque_id: string
          estado: string
          fecha_emision: string | null
          folio_detectado: string | null
          folio_serie: string | null
          ia_estado: string
          ia_payload: Json | null
          id: string
          metadatos_verificados: boolean
          moneda_declarada: string | null
          moneda_detectada: string | null
          monto_declarado: number | null
          nombre_archivo: string
          nota: string | null
          organization_id: string
          proveedor_factura_id: string | null
          proveedor_id: string | null
          rechazo_motivo: string | null
          rfc_emisor: string | null
          sin_costo_capturado: boolean
          subido_por: string | null
          subtotal_detectado: number | null
          total_detectado: number | null
          updated_at: string
          uuid_fiscal: string | null
          xml_hash: string | null
          xml_nombre: string | null
          xml_path: string | null
        }
        ComputedFields: never
        Insert: {
          archivo_hash: string
          archivo_path: string
          capturado_por?: string | null
          created_at?: string
          deleted_at?: string | null
          embarque_id: string
          estado?: string
          fecha_emision?: string | null
          folio_detectado?: string | null
          folio_serie?: string | null
          ia_estado?: string
          ia_payload?: Json | null
          id?: string
          metadatos_verificados?: boolean
          moneda_declarada?: string | null
          moneda_detectada?: string | null
          monto_declarado?: number | null
          nombre_archivo: string
          nota?: string | null
          organization_id: string
          proveedor_factura_id?: string | null
          proveedor_id?: string | null
          rechazo_motivo?: string | null
          rfc_emisor?: string | null
          sin_costo_capturado?: boolean
          subido_por?: string | null
          subtotal_detectado?: number | null
          total_detectado?: number | null
          updated_at?: string
          uuid_fiscal?: string | null
          xml_hash?: string | null
          xml_nombre?: string | null
          xml_path?: string | null
        }
        Update: {
          archivo_hash?: string
          archivo_path?: string
          capturado_por?: string | null
          created_at?: string
          deleted_at?: string | null
          embarque_id?: string
          estado?: string
          fecha_emision?: string | null
          folio_detectado?: string | null
          folio_serie?: string | null
          ia_estado?: string
          ia_payload?: Json | null
          id?: string
          metadatos_verificados?: boolean
          moneda_declarada?: string | null
          moneda_detectada?: string | null
          monto_declarado?: number | null
          nombre_archivo?: string
          nota?: string | null
          organization_id?: string
          proveedor_factura_id?: string | null
          proveedor_id?: string | null
          rechazo_motivo?: string | null
          rfc_emisor?: string | null
          sin_costo_capturado?: boolean
          subido_por?: string | null
          subtotal_detectado?: number | null
          total_detectado?: number | null
          updated_at?: string
          uuid_fiscal?: string | null
          xml_hash?: string | null
          xml_nombre?: string | null
          xml_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "embarque_facturas_entrantes_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarque_facturas_entrantes_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "cxp_alertas_vencimiento"
            referencedColumns: ["proveedor_factura_id"]
          },
          {
            foreignKeyName: "embarque_facturas_entrantes_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "proveedor_facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarque_facturas_entrantes_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "v_proveedor_facturas_saldo"
            referencedColumns: ["proveedor_factura_id"]
          },
          {
            foreignKeyName: "embarque_facturas_entrantes_proveedor_id_fkey"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
        ]
      }
      embarque_facturas_entrantes_conceptos: {
        Row: {
          concepto_costo_id: string
          created_at: string
          entrante_id: string
          id: string
          monto_sugerido: number | null
          organization_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          concepto_costo_id: string
          created_at?: string
          entrante_id: string
          id?: string
          monto_sugerido?: number | null
          organization_id: string
          updated_at?: string
        }
        Update: {
          concepto_costo_id?: string
          created_at?: string
          entrante_id?: string
          id?: string
          monto_sugerido?: number | null
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "embarque_facturas_entrantes_conceptos_concepto_costo_id_fkey"
            columns: ["concepto_costo_id"]
            isOneToOne: false
            referencedRelation: "conceptos_costo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarque_facturas_entrantes_conceptos_entrante_id_fkey"
            columns: ["entrante_id"]
            isOneToOne: false
            referencedRelation: "embarque_facturas_entrantes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarque_facturas_entrantes_conceptos_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      embarque_fechas_entrega: {
        Row: {
          documento_archivo: string | null
          documento_id: string | null
          documento_nombre: string | null
          embarque_id: string
          estado: string
          fecha_anterior: string | null
          fecha_propuesta: string
          id: string
          motivo: string
          motivo_resolucion: string | null
          organization_id: string
          resuelto_en: string | null
          resuelto_por: string | null
          solicitado_en: string
          solicitado_por: string
        }
        ComputedFields: never
        Insert: {
          documento_archivo?: string | null
          documento_id?: string | null
          documento_nombre?: string | null
          embarque_id: string
          estado: string
          fecha_anterior?: string | null
          fecha_propuesta: string
          id: string
          motivo: string
          motivo_resolucion?: string | null
          organization_id: string
          resuelto_en?: string | null
          resuelto_por?: string | null
          solicitado_en?: string
          solicitado_por: string
        }
        Update: {
          documento_archivo?: string | null
          documento_id?: string | null
          documento_nombre?: string | null
          embarque_id?: string
          estado?: string
          fecha_anterior?: string | null
          fecha_propuesta?: string
          id?: string
          motivo?: string
          motivo_resolucion?: string | null
          organization_id?: string
          resuelto_en?: string | null
          resuelto_por?: string | null
          solicitado_en?: string
          solicitado_por?: string
        }
        Relationships: [
          {
            foreignKeyName: "embarque_fechas_entrega_documento_id_fkey"
            columns: ["documento_id"]
            isOneToOne: false
            referencedRelation: "documentos_embarque"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarque_fechas_entrega_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarque_fechas_entrega_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      embarque_garantias_contenedor: {
        Row: {
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          embarque_contenedor_id: string
          embarque_id: string
          estado: string
          fecha_deposito: string | null
          fecha_liberacion: string | null
          fecha_limite_devolucion: string | null
          id: string
          monto_deposito_usd: number
          naviera_id: string | null
          notas: string | null
          organization_id: string
          proveedor_factura_id: string | null
          referencia_deposito: string | null
          tiene_carta_garantia: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          embarque_contenedor_id: string
          embarque_id: string
          estado?: string
          fecha_deposito?: string | null
          fecha_liberacion?: string | null
          fecha_limite_devolucion?: string | null
          id?: string
          monto_deposito_usd?: number
          naviera_id?: string | null
          notas?: string | null
          organization_id?: string
          proveedor_factura_id?: string | null
          referencia_deposito?: string | null
          tiene_carta_garantia?: boolean
          updated_at?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          embarque_contenedor_id?: string
          embarque_id?: string
          estado?: string
          fecha_deposito?: string | null
          fecha_liberacion?: string | null
          fecha_limite_devolucion?: string | null
          id?: string
          monto_deposito_usd?: number
          naviera_id?: string | null
          notas?: string | null
          organization_id?: string
          proveedor_factura_id?: string | null
          referencia_deposito?: string | null
          tiene_carta_garantia?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "embarque_garantias_contenedor_embarque_contenedor_id_fkey"
            columns: ["embarque_contenedor_id"]
            isOneToOne: true
            referencedRelation: "embarque_contenedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarque_garantias_contenedor_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarque_garantias_contenedor_naviera_id_fkey"
            columns: ["naviera_id"]
            isOneToOne: false
            referencedRelation: "navieras"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarque_garantias_contenedor_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarque_garantias_contenedor_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "cxp_alertas_vencimiento"
            referencedColumns: ["proveedor_factura_id"]
          },
          {
            foreignKeyName: "embarque_garantias_contenedor_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "proveedor_facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarque_garantias_contenedor_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "v_proveedor_facturas_saldo"
            referencedColumns: ["proveedor_factura_id"]
          },
        ]
      }
      embarque_garantias_historial: {
        Row: {
          changed_at: string
          changed_by: string | null
          estado_anterior: string | null
          estado_nuevo: string
          garantia_id: string
          id: string
          monto_deposito_usd: number | null
          notas: string | null
          organization_id: string
          referencia_deposito: string | null
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          estado_anterior?: string | null
          estado_nuevo: string
          garantia_id: string
          id?: string
          monto_deposito_usd?: number | null
          notas?: string | null
          organization_id: string
          referencia_deposito?: string | null
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          estado_anterior?: string | null
          estado_nuevo?: string
          garantia_id?: string
          id?: string
          monto_deposito_usd?: number | null
          notas?: string | null
          organization_id?: string
          referencia_deposito?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "embarque_garantias_historial_garantia_id_fkey"
            columns: ["garantia_id"]
            isOneToOne: false
            referencedRelation: "embarque_garantias_contenedor"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarque_garantias_historial_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      embarque_revisiones_fiscales: {
        Row: {
          actor_id: string
          aplicada_at: string | null
          conceptos_anteriores: NonNullable<Json>
          created_at: string
          embarque_id: string
          id: string
          motivo: string
          organization_id: string
          snapshot_anterior: NonNullable<Json>
          snapshot_nuevo: NonNullable<Json>
          transaccion: number
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          aplicada_at?: string | null
          conceptos_anteriores: NonNullable<Json>
          created_at?: string
          embarque_id: string
          id?: string
          motivo: string
          organization_id: string
          snapshot_anterior: NonNullable<Json>
          snapshot_nuevo: NonNullable<Json>
          transaccion: number
        }
        Update: {
          actor_id?: string
          aplicada_at?: string | null
          conceptos_anteriores?: NonNullable<Json>
          created_at?: string
          embarque_id?: string
          id?: string
          motivo?: string
          organization_id?: string
          snapshot_anterior?: NonNullable<Json>
          snapshot_nuevo?: NonNullable<Json>
          transaccion?: number
        }
        Relationships: [
          {
            foreignKeyName: "embarque_revisiones_fiscales_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarque_revisiones_fiscales_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      embarque_terminaciones: {
        Row: {
          alcance: string
          autor: string
          documento: string
          documento_id: string
          embarque_id: string
          fecha: string
          huella: string
          id: string
          motivo: string
          organization_id: string
          registrado: string
          revision: number
          solicitud: string
        }
        ComputedFields: never
        Insert: {
          alcance: string
          autor: string
          documento: string
          documento_id: string
          embarque_id: string
          fecha: string
          huella: string
          id?: string
          motivo: string
          organization_id: string
          registrado?: string
          revision: number
          solicitud: string
        }
        Update: {
          alcance?: string
          autor?: string
          documento?: string
          documento_id?: string
          embarque_id?: string
          fecha?: string
          huella?: string
          id?: string
          motivo?: string
          organization_id?: string
          registrado?: string
          revision?: number
          solicitud?: string
        }
        Relationships: [
          {
            foreignKeyName: "embarque_terminaciones_documento_id_fkey"
            columns: ["documento_id"]
            isOneToOne: false
            referencedRelation: "documentos_embarque"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarque_terminaciones_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarque_terminaciones_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      embarques: {
        Row: {
          aerolinea: string | null
          aeropuerto_destino: string | null
          aeropuerto_origen: string | null
          agente: string | null
          agente_aduanal_id: string | null
          agente_id: string | null
          bl_house: string | null
          bl_master: string | null
          buque: string | null
          carta_garantia: boolean
          carta_porte: string | null
          cerrado_at: string | null
          cerrado_por: string | null
          cerrado_snapshot: Json | null
          ciudad_destino: string | null
          ciudad_origen: string | null
          cliente_id: string
          cliente_nombre: string
          cobro_cliente_actualizado_at: string | null
          cobro_cliente_status: string
          consignatario: string
          contenedor: string | null
          cotizacion_id: string | null
          created_at: string
          created_by: string | null
          created_by_email: string | null
          deleted_at: string | null
          deleted_by: string | null
          descripcion_mercancia: string
          dias_almacenaje: number
          dias_libres_destino: number
          estado: Database["public"]["Enums"]["estado_embarque"]
          eta: string | null
          eta_original: string | null
          etd: string | null
          etd_original: string | null
          expediente: string | null
          facturado_historico: boolean
          fecha_creacion: string
          fecha_llegada_real: string | null
          hawb: string | null
          id: string
          incoterm: Database["public"]["Enums"]["incoterm"]
          mawb: string | null
          modo: Database["public"]["Enums"]["modo_transporte"]
          msds_archivo: string | null
          naviera: string | null
          naviera_id: string | null
          notas: string | null
          operador: string
          organization_id: string
          peso_kg: number
          piezas: number
          puerto_destino: string | null
          puerto_destino_id: string | null
          puerto_origen: string | null
          puerto_origen_id: string | null
          reabierto_at: string | null
          reabierto_motivo: string | null
          reabierto_por: string | null
          seguro: boolean
          shipper: string
          sin_comision: boolean | null
          tarifa_decision: string | null
          tarifa_delta_jsonb: Json | null
          tarifa_id: string | null
          tarifa_id_aplicada: string | null
          tarifa_id_original: string | null
          tarifa_revalidada_en: string | null
          tarifa_revalidada_por: string | null
          tiene_proforma: boolean
          tipo: Database["public"]["Enums"]["tipo_operacion"]
          tipo_cambio_eur: number | null
          tipo_cambio_usd: number | null
          tipo_carga: string
          tipo_contenedor: string | null
          tipo_servicio:
            | Database["public"]["Enums"]["tipo_servicio_maritimo"]
            | null
          transportista: string | null
          updated_at: string
          valor_seguro_usd: number | null
          vendedora_id: string | null
          viaje: string | null
          volumen_m3: number
          portal_orden_eta: number[] | null
        }
        ComputedFields: "portal_orden_eta"
        Insert: {
          aerolinea?: string | null
          aeropuerto_destino?: string | null
          aeropuerto_origen?: string | null
          agente?: string | null
          agente_aduanal_id?: string | null
          agente_id?: string | null
          bl_house?: string | null
          bl_master?: string | null
          buque?: string | null
          carta_garantia?: boolean
          carta_porte?: string | null
          cerrado_at?: string | null
          cerrado_por?: string | null
          cerrado_snapshot?: Json | null
          ciudad_destino?: string | null
          ciudad_origen?: string | null
          cliente_id: string
          cliente_nombre?: string
          cobro_cliente_actualizado_at?: string | null
          cobro_cliente_status?: string
          consignatario?: string
          contenedor?: string | null
          cotizacion_id?: string | null
          created_at?: string
          created_by?: string | null
          created_by_email?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          descripcion_mercancia?: string
          dias_almacenaje?: number
          dias_libres_destino?: number
          estado?: Database["public"]["Enums"]["estado_embarque"]
          eta?: string | null
          eta_original?: string | null
          etd?: string | null
          etd_original?: string | null
          expediente?: string | null
          facturado_historico?: boolean
          fecha_creacion?: string
          fecha_llegada_real?: string | null
          hawb?: string | null
          id?: string
          incoterm?: Database["public"]["Enums"]["incoterm"]
          mawb?: string | null
          modo: Database["public"]["Enums"]["modo_transporte"]
          msds_archivo?: string | null
          naviera?: string | null
          naviera_id?: string | null
          notas?: string | null
          operador?: string
          organization_id?: string
          peso_kg?: number
          piezas?: number
          puerto_destino?: string | null
          puerto_destino_id?: string | null
          puerto_origen?: string | null
          puerto_origen_id?: string | null
          reabierto_at?: string | null
          reabierto_motivo?: string | null
          reabierto_por?: string | null
          seguro?: boolean
          shipper?: string
          sin_comision?: boolean | null
          tarifa_decision?: string | null
          tarifa_delta_jsonb?: Json | null
          tarifa_id?: string | null
          tarifa_id_aplicada?: string | null
          tarifa_id_original?: string | null
          tarifa_revalidada_en?: string | null
          tarifa_revalidada_por?: string | null
          tiene_proforma?: boolean
          tipo: Database["public"]["Enums"]["tipo_operacion"]
          tipo_cambio_eur?: number | null
          tipo_cambio_usd?: number | null
          tipo_carga?: string
          tipo_contenedor?: string | null
          tipo_servicio?:
            | Database["public"]["Enums"]["tipo_servicio_maritimo"]
            | null
          transportista?: string | null
          updated_at?: string
          valor_seguro_usd?: number | null
          vendedora_id?: string | null
          viaje?: string | null
          volumen_m3?: number
        }
        Update: {
          aerolinea?: string | null
          aeropuerto_destino?: string | null
          aeropuerto_origen?: string | null
          agente?: string | null
          agente_aduanal_id?: string | null
          agente_id?: string | null
          bl_house?: string | null
          bl_master?: string | null
          buque?: string | null
          carta_garantia?: boolean
          carta_porte?: string | null
          cerrado_at?: string | null
          cerrado_por?: string | null
          cerrado_snapshot?: Json | null
          ciudad_destino?: string | null
          ciudad_origen?: string | null
          cliente_id?: string
          cliente_nombre?: string
          cobro_cliente_actualizado_at?: string | null
          cobro_cliente_status?: string
          consignatario?: string
          contenedor?: string | null
          cotizacion_id?: string | null
          created_at?: string
          created_by?: string | null
          created_by_email?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          descripcion_mercancia?: string
          dias_almacenaje?: number
          dias_libres_destino?: number
          estado?: Database["public"]["Enums"]["estado_embarque"]
          eta?: string | null
          eta_original?: string | null
          etd?: string | null
          etd_original?: string | null
          expediente?: string | null
          facturado_historico?: boolean
          fecha_creacion?: string
          fecha_llegada_real?: string | null
          hawb?: string | null
          id?: string
          incoterm?: Database["public"]["Enums"]["incoterm"]
          mawb?: string | null
          modo?: Database["public"]["Enums"]["modo_transporte"]
          msds_archivo?: string | null
          naviera?: string | null
          naviera_id?: string | null
          notas?: string | null
          operador?: string
          organization_id?: string
          peso_kg?: number
          piezas?: number
          puerto_destino?: string | null
          puerto_destino_id?: string | null
          puerto_origen?: string | null
          puerto_origen_id?: string | null
          reabierto_at?: string | null
          reabierto_motivo?: string | null
          reabierto_por?: string | null
          seguro?: boolean
          shipper?: string
          sin_comision?: boolean | null
          tarifa_decision?: string | null
          tarifa_delta_jsonb?: Json | null
          tarifa_id?: string | null
          tarifa_id_aplicada?: string | null
          tarifa_id_original?: string | null
          tarifa_revalidada_en?: string | null
          tarifa_revalidada_por?: string | null
          tiene_proforma?: boolean
          tipo?: Database["public"]["Enums"]["tipo_operacion"]
          tipo_cambio_eur?: number | null
          tipo_cambio_usd?: number | null
          tipo_carga?: string
          tipo_contenedor?: string | null
          tipo_servicio?:
            | Database["public"]["Enums"]["tipo_servicio_maritimo"]
            | null
          transportista?: string | null
          updated_at?: string
          valor_seguro_usd?: number | null
          vendedora_id?: string | null
          viaje?: string | null
          volumen_m3?: number
        }
        Relationships: [
          {
            foreignKeyName: "embarques_agente_aduanal_id_fkey"
            columns: ["agente_aduanal_id"]
            isOneToOne: false
            referencedRelation: "agentes_aduanales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarques_agente_id_fkey"
            columns: ["agente_id"]
            isOneToOne: false
            referencedRelation: "costeo_agentes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarques_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarques_cotizacion_id_fkey"
            columns: ["cotizacion_id"]
            isOneToOne: false
            referencedRelation: "cotizaciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarques_naviera_id_fkey"
            columns: ["naviera_id"]
            isOneToOne: false
            referencedRelation: "navieras"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarques_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarques_puerto_destino_id_fkey"
            columns: ["puerto_destino_id"]
            isOneToOne: false
            referencedRelation: "puertos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarques_puerto_origen_id_fkey"
            columns: ["puerto_origen_id"]
            isOneToOne: false
            referencedRelation: "puertos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarques_tarifa_id_aplicada_fkey"
            columns: ["tarifa_id_aplicada"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarques_tarifa_id_aplicada_fkey"
            columns: ["tarifa_id_aplicada"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas_vigentes_v"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarques_tarifa_id_fkey"
            columns: ["tarifa_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarques_tarifa_id_fkey"
            columns: ["tarifa_id"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas_vigentes_v"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarques_tarifa_id_original_fkey"
            columns: ["tarifa_id_original"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "embarques_tarifa_id_original_fkey"
            columns: ["tarifa_id_original"]
            isOneToOne: false
            referencedRelation: "costeo_tarifas_vigentes_v"
            referencedColumns: ["id"]
          },
        ]
      }
      eventos_embarque: {
        Row: {
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          descripcion: string
          embarque_id: string
          fecha: string
          id: string
          organization_id: string
          tipo: Database["public"]["Enums"]["tipo_evento_tracking"]
          ubicacion: string
          updated_at: string | null
          usuario: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          descripcion?: string
          embarque_id: string
          fecha?: string
          id?: string
          organization_id?: string
          tipo: Database["public"]["Enums"]["tipo_evento_tracking"]
          ubicacion?: string
          updated_at?: string | null
          usuario?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          descripcion?: string
          embarque_id?: string
          fecha?: string
          id?: string
          organization_id?: string
          tipo?: Database["public"]["Enums"]["tipo_evento_tracking"]
          ubicacion?: string
          updated_at?: string | null
          usuario?: string
        }
        Relationships: [
          {
            foreignKeyName: "eventos_embarque_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "eventos_embarque_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      factura_embarques: {
        Row: {
          activa: boolean
          created_at: string
          embarque_id: string
          factura_id: string
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          activa?: boolean
          created_at?: string
          embarque_id: string
          factura_id: string
          organization_id: string
        }
        Update: {
          activa?: boolean
          created_at?: string
          embarque_id?: string
          factura_id?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "factura_embarques_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "factura_embarques_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "factura_embarques_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      factura_envios: {
        Row: {
          asunto: string | null
          cc: NonNullable<Json>
          created_at: string
          destinatarios: NonNullable<Json>
          enviado_por: string | null
          error: string | null
          estado: string
          factura_id: string
          id: string
          mensaje: string | null
          organization_id: string
          pdf_link_publico: string | null
          pdf_storage_path: string | null
          xml_link_publico: string | null
          xml_storage_path: string | null
        }
        ComputedFields: never
        Insert: {
          asunto?: string | null
          cc?: NonNullable<Json>
          created_at?: string
          destinatarios?: NonNullable<Json>
          enviado_por?: string | null
          error?: string | null
          estado?: string
          factura_id: string
          id?: string
          mensaje?: string | null
          organization_id: string
          pdf_link_publico?: string | null
          pdf_storage_path?: string | null
          xml_link_publico?: string | null
          xml_storage_path?: string | null
        }
        Update: {
          asunto?: string | null
          cc?: NonNullable<Json>
          created_at?: string
          destinatarios?: NonNullable<Json>
          enviado_por?: string | null
          error?: string | null
          estado?: string
          factura_id?: string
          id?: string
          mensaje?: string | null
          organization_id?: string
          pdf_link_publico?: string | null
          pdf_storage_path?: string | null
          xml_link_publico?: string | null
          xml_storage_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "factura_envios_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
        ]
      }
      factura_notas_credito: {
        Row: {
          acuse_cancelacion_fecha: string | null
          acuse_cancelacion_status: string | null
          acuse_cancelacion_xml: string | null
          ambiente: Database["public"]["Enums"]["ambiente_facturapi"] | null
          aprobada_at: string | null
          aprobada_por: string | null
          cancelacion_motivo: string | null
          cancelacion_solicitada_en: string | null
          cancelacion_vence_en: string | null
          cancelado_en: string | null
          cancellation_status: string
          conceptos: NonNullable<Json>
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          descripcion: string
          estado: Database["public"]["Enums"]["estado_nota_credito"]
          factura_id: string
          facturapi_claim_at: string | null
          facturapi_id: string | null
          facturapi_pendiente_at: string | null
          facturapi_pendiente_id: string | null
          fecha_emision: string
          folio: string
          folio_fiscal: number | null
          forma_pago: string | null
          id: string
          moneda: Database["public"]["Enums"]["moneda"]
          monto: number
          motivo: Database["public"]["Enums"]["motivo_nota_credito"]
          organization_id: string
          pdf_url: string | null
          reconciliacion_checked_at: string | null
          serie: string | null
          timbrado_en: string | null
          timbrado_por: string | null
          tipo_cambio: number
          updated_at: string
          uso_cfdi: string | null
          uuid_fiscal: string | null
          xml_backup_path: string | null
          xml_url: string | null
        }
        ComputedFields: never
        Insert: {
          acuse_cancelacion_fecha?: string | null
          acuse_cancelacion_status?: string | null
          acuse_cancelacion_xml?: string | null
          ambiente?: Database["public"]["Enums"]["ambiente_facturapi"] | null
          aprobada_at?: string | null
          aprobada_por?: string | null
          cancelacion_motivo?: string | null
          cancelacion_solicitada_en?: string | null
          cancelacion_vence_en?: string | null
          cancelado_en?: string | null
          cancellation_status?: string
          conceptos?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          descripcion?: string
          estado?: Database["public"]["Enums"]["estado_nota_credito"]
          factura_id: string
          facturapi_claim_at?: string | null
          facturapi_id?: string | null
          facturapi_pendiente_at?: string | null
          facturapi_pendiente_id?: string | null
          fecha_emision?: string
          folio: string
          folio_fiscal?: number | null
          forma_pago?: string | null
          id?: string
          moneda?: Database["public"]["Enums"]["moneda"]
          monto: number
          motivo?: Database["public"]["Enums"]["motivo_nota_credito"]
          organization_id?: string
          pdf_url?: string | null
          reconciliacion_checked_at?: string | null
          serie?: string | null
          timbrado_en?: string | null
          timbrado_por?: string | null
          tipo_cambio?: number
          updated_at?: string
          uso_cfdi?: string | null
          uuid_fiscal?: string | null
          xml_backup_path?: string | null
          xml_url?: string | null
        }
        Update: {
          acuse_cancelacion_fecha?: string | null
          acuse_cancelacion_status?: string | null
          acuse_cancelacion_xml?: string | null
          ambiente?: Database["public"]["Enums"]["ambiente_facturapi"] | null
          aprobada_at?: string | null
          aprobada_por?: string | null
          cancelacion_motivo?: string | null
          cancelacion_solicitada_en?: string | null
          cancelacion_vence_en?: string | null
          cancelado_en?: string | null
          cancellation_status?: string
          conceptos?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          descripcion?: string
          estado?: Database["public"]["Enums"]["estado_nota_credito"]
          factura_id?: string
          facturapi_claim_at?: string | null
          facturapi_id?: string | null
          facturapi_pendiente_at?: string | null
          facturapi_pendiente_id?: string | null
          fecha_emision?: string
          folio?: string
          folio_fiscal?: number | null
          forma_pago?: string | null
          id?: string
          moneda?: Database["public"]["Enums"]["moneda"]
          monto?: number
          motivo?: Database["public"]["Enums"]["motivo_nota_credito"]
          organization_id?: string
          pdf_url?: string | null
          reconciliacion_checked_at?: string | null
          serie?: string | null
          timbrado_en?: string | null
          timbrado_por?: string | null
          tipo_cambio?: number
          updated_at?: string
          uso_cfdi?: string | null
          uuid_fiscal?: string | null
          xml_backup_path?: string | null
          xml_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "factura_notas_credito_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "factura_notas_credito_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      factura_recordatorios: {
        Row: {
          canal: string
          created_at: string
          enviado_por: string
          factura_id: string
          id: string
          nota: string | null
          organization_id: string
        }
        ComputedFields: never
        Insert: {
          canal?: string
          created_at?: string
          enviado_por: string
          factura_id: string
          id?: string
          nota?: string | null
          organization_id: string
        }
        Update: {
          canal?: string
          created_at?: string
          enviado_por?: string
          factura_id?: string
          id?: string
          nota?: string | null
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "factura_recordatorios_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
        ]
      }
      factura_series: {
        Row: {
          activa: boolean
          codigo: string
          created_at: string
          descripcion: string | null
          es_default: boolean
          folio_actual: number
          folio_inicial: number
          id: string
          organization_id: string
          prefijo: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activa?: boolean
          codigo: string
          created_at?: string
          descripcion?: string | null
          es_default?: boolean
          folio_actual?: number
          folio_inicial?: number
          id?: string
          organization_id?: string
          prefijo?: string
          updated_at?: string
        }
        Update: {
          activa?: boolean
          codigo?: string
          created_at?: string
          descripcion?: string | null
          es_default?: boolean
          folio_actual?: number
          folio_inicial?: number
          id?: string
          organization_id?: string
          prefijo?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "factura_series_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      facturapi_credenciales: {
        Row: {
          ambiente: string
          api_key_live_last4: string | null
          api_key_live_secret_name: string | null
          api_key_live_vault_id: string | null
          api_key_sandbox_last4: string | null
          api_key_sandbox_secret_name: string | null
          api_key_sandbox_vault_id: string | null
          certificado_cargado: boolean
          certificado_vence_at: string | null
          created_at: string
          datos_fiscales_completos: boolean
          facturapi_org_id: string | null
          last_test_timbre_at: string | null
          organization_id: string
          updated_at: string
          webhook_estado_live: string | null
          webhook_estado_sandbox: string | null
          webhook_eventos_live: string[] | null
          webhook_eventos_sandbox: string[] | null
          webhook_id_live: string | null
          webhook_id_sandbox: string | null
          webhook_secret: string | null
          webhook_secret_live: string | null
          webhook_secret_sandbox: string | null
          webhook_url_live: string | null
          webhook_url_sandbox: string | null
          webhook_verificado_live_at: string | null
          webhook_verificado_sandbox_at: string | null
        }
        ComputedFields: never
        Insert: {
          ambiente?: string
          api_key_live_last4?: string | null
          api_key_live_secret_name?: string | null
          api_key_live_vault_id?: string | null
          api_key_sandbox_last4?: string | null
          api_key_sandbox_secret_name?: string | null
          api_key_sandbox_vault_id?: string | null
          certificado_cargado?: boolean
          certificado_vence_at?: string | null
          created_at?: string
          datos_fiscales_completos?: boolean
          facturapi_org_id?: string | null
          last_test_timbre_at?: string | null
          organization_id: string
          updated_at?: string
          webhook_estado_live?: string | null
          webhook_estado_sandbox?: string | null
          webhook_eventos_live?: string[] | null
          webhook_eventos_sandbox?: string[] | null
          webhook_id_live?: string | null
          webhook_id_sandbox?: string | null
          webhook_secret?: string | null
          webhook_secret_live?: string | null
          webhook_secret_sandbox?: string | null
          webhook_url_live?: string | null
          webhook_url_sandbox?: string | null
          webhook_verificado_live_at?: string | null
          webhook_verificado_sandbox_at?: string | null
        }
        Update: {
          ambiente?: string
          api_key_live_last4?: string | null
          api_key_live_secret_name?: string | null
          api_key_live_vault_id?: string | null
          api_key_sandbox_last4?: string | null
          api_key_sandbox_secret_name?: string | null
          api_key_sandbox_vault_id?: string | null
          certificado_cargado?: boolean
          certificado_vence_at?: string | null
          created_at?: string
          datos_fiscales_completos?: boolean
          facturapi_org_id?: string | null
          last_test_timbre_at?: string | null
          organization_id?: string
          updated_at?: string
          webhook_estado_live?: string | null
          webhook_estado_sandbox?: string | null
          webhook_eventos_live?: string[] | null
          webhook_eventos_sandbox?: string[] | null
          webhook_id_live?: string | null
          webhook_id_sandbox?: string | null
          webhook_secret?: string | null
          webhook_secret_live?: string | null
          webhook_secret_sandbox?: string | null
          webhook_url_live?: string | null
          webhook_url_sandbox?: string | null
          webhook_verificado_live_at?: string | null
          webhook_verificado_sandbox_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "facturapi_credenciales_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      facturapi_webhook_eventos: {
        Row: {
          event_id: string
          event_type: string
          id: string
          organization_id: string
          payload: Json | null
          procesamiento_disponible_en: string | null
          procesamiento_estado: string
          procesamiento_finalizado_en: string | null
          procesamiento_intentos: number
          procesamiento_motivo: string | null
          procesamiento_token: string | null
          received_at: string
        }
        ComputedFields: never
        Insert: {
          event_id: string
          event_type: string
          id?: string
          organization_id: string
          payload?: Json | null
          procesamiento_disponible_en?: string | null
          procesamiento_estado?: string
          procesamiento_finalizado_en?: string | null
          procesamiento_intentos?: number
          procesamiento_motivo?: string | null
          procesamiento_token?: string | null
          received_at?: string
        }
        Update: {
          event_id?: string
          event_type?: string
          id?: string
          organization_id?: string
          payload?: Json | null
          procesamiento_disponible_en?: string | null
          procesamiento_estado?: string
          procesamiento_finalizado_en?: string | null
          procesamiento_intentos?: number
          procesamiento_motivo?: string | null
          procesamiento_token?: string | null
          received_at?: string
        }
        Relationships: []
      }
      facturas: {
        Row: {
          acuse_cancelacion_fecha: string | null
          acuse_cancelacion_status: string | null
          acuse_cancelacion_xml: string | null
          ambiente: Database["public"]["Enums"]["ambiente_facturapi"] | null
          cancelacion_motivo: string | null
          cancelacion_solicitada_en: string | null
          cancelacion_vence_en: string | null
          cancelado_en: string | null
          cancellation_status: string | null
          cliente_id: string
          cliente_nombre: string
          cotizacion_id: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          dias_credito: number | null
          embarque_id: string | null
          enviada_cliente_at: string | null
          estado: Database["public"]["Enums"]["estado_factura"]
          evaluacion_fiscal: Json | null
          expediente: string
          factura_pdf_url: string | null
          factura_xml_backup_path: string | null
          factura_xml_url: string | null
          facturapi_claim_at: string | null
          facturapi_id: string | null
          facturapi_pendiente_at: string | null
          facturapi_pendiente_id: string | null
          fecha_emision: string
          fecha_vencimiento: string
          folio_fiscal: number | null
          forma_pago: string | null
          id: string
          iva: number
          metodo_pago: string | null
          moneda: Database["public"]["Enums"]["moneda"]
          notas: string | null
          numero: string
          organization_id: string
          origen: Database["public"]["Enums"]["origen_factura"]
          proforma_id: string | null
          reconciliacion_checked_at: string | null
          referencia_bl: string | null
          ret_isr: number
          ret_iva: number
          rfc_cliente: string | null
          serie: string | null
          serie_id: string | null
          snapshot_emision: Json | null
          subtotal: number
          sustituida_por: string | null
          sustituye_a: string | null
          timbrado_en: string | null
          timbrado_por: string | null
          tipo_cambio: number | null
          total: number
          updated_at: string
          uso_cfdi: string | null
          uuid_estatus_sat: string | null
          uuid_fiscal: string | null
          uuid_verificado: boolean
          uuid_verificado_fecha: string | null
          _ag19_ajuste: string | null
          _isr_proyectar_retenciones_rep: {
            pago_id: string
            ret_isr: number
            ret_iva: number
          } | null
        }
        ComputedFields: "_ag19_ajuste" | "_isr_proyectar_retenciones_rep"
        Insert: {
          acuse_cancelacion_fecha?: string | null
          acuse_cancelacion_status?: string | null
          acuse_cancelacion_xml?: string | null
          ambiente?: Database["public"]["Enums"]["ambiente_facturapi"] | null
          cancelacion_motivo?: string | null
          cancelacion_solicitada_en?: string | null
          cancelacion_vence_en?: string | null
          cancelado_en?: string | null
          cancellation_status?: string | null
          cliente_id: string
          cliente_nombre?: string
          cotizacion_id?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          dias_credito?: number | null
          embarque_id?: string | null
          enviada_cliente_at?: string | null
          estado?: Database["public"]["Enums"]["estado_factura"]
          evaluacion_fiscal?: Json | null
          expediente?: string
          factura_pdf_url?: string | null
          factura_xml_backup_path?: string | null
          factura_xml_url?: string | null
          facturapi_claim_at?: string | null
          facturapi_id?: string | null
          facturapi_pendiente_at?: string | null
          facturapi_pendiente_id?: string | null
          fecha_emision?: string
          fecha_vencimiento: string
          folio_fiscal?: number | null
          forma_pago?: string | null
          id?: string
          iva?: number
          metodo_pago?: string | null
          moneda?: Database["public"]["Enums"]["moneda"]
          notas?: string | null
          numero: string
          organization_id?: string
          origen?: Database["public"]["Enums"]["origen_factura"]
          proforma_id?: string | null
          reconciliacion_checked_at?: string | null
          referencia_bl?: string | null
          ret_isr?: number
          ret_iva?: number
          rfc_cliente?: string | null
          serie?: string | null
          serie_id?: string | null
          snapshot_emision?: Json | null
          subtotal?: number
          sustituida_por?: string | null
          sustituye_a?: string | null
          timbrado_en?: string | null
          timbrado_por?: string | null
          tipo_cambio?: number | null
          total?: number
          updated_at?: string
          uso_cfdi?: string | null
          uuid_estatus_sat?: string | null
          uuid_fiscal?: string | null
          uuid_verificado?: boolean
          uuid_verificado_fecha?: string | null
        }
        Update: {
          acuse_cancelacion_fecha?: string | null
          acuse_cancelacion_status?: string | null
          acuse_cancelacion_xml?: string | null
          ambiente?: Database["public"]["Enums"]["ambiente_facturapi"] | null
          cancelacion_motivo?: string | null
          cancelacion_solicitada_en?: string | null
          cancelacion_vence_en?: string | null
          cancelado_en?: string | null
          cancellation_status?: string | null
          cliente_id?: string
          cliente_nombre?: string
          cotizacion_id?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          dias_credito?: number | null
          embarque_id?: string | null
          enviada_cliente_at?: string | null
          estado?: Database["public"]["Enums"]["estado_factura"]
          evaluacion_fiscal?: Json | null
          expediente?: string
          factura_pdf_url?: string | null
          factura_xml_backup_path?: string | null
          factura_xml_url?: string | null
          facturapi_claim_at?: string | null
          facturapi_id?: string | null
          facturapi_pendiente_at?: string | null
          facturapi_pendiente_id?: string | null
          fecha_emision?: string
          fecha_vencimiento?: string
          folio_fiscal?: number | null
          forma_pago?: string | null
          id?: string
          iva?: number
          metodo_pago?: string | null
          moneda?: Database["public"]["Enums"]["moneda"]
          notas?: string | null
          numero?: string
          organization_id?: string
          origen?: Database["public"]["Enums"]["origen_factura"]
          proforma_id?: string | null
          reconciliacion_checked_at?: string | null
          referencia_bl?: string | null
          ret_isr?: number
          ret_iva?: number
          rfc_cliente?: string | null
          serie?: string | null
          serie_id?: string | null
          snapshot_emision?: Json | null
          subtotal?: number
          sustituida_por?: string | null
          sustituye_a?: string | null
          timbrado_en?: string | null
          timbrado_por?: string | null
          tipo_cambio?: number | null
          total?: number
          updated_at?: string
          uso_cfdi?: string | null
          uuid_estatus_sat?: string | null
          uuid_fiscal?: string | null
          uuid_verificado?: boolean
          uuid_verificado_fecha?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "facturas_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "facturas_cotizacion_id_fkey"
            columns: ["cotizacion_id"]
            isOneToOne: false
            referencedRelation: "cotizaciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "facturas_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "facturas_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "facturas_proforma_id_fkey"
            columns: ["proforma_id"]
            isOneToOne: false
            referencedRelation: "proformas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "facturas_proforma_id_fkey"
            columns: ["proforma_id"]
            isOneToOne: false
            referencedRelation: "v_proforma_factura_link"
            referencedColumns: ["proforma_id"]
          },
          {
            foreignKeyName: "facturas_serie_id_fkey"
            columns: ["serie_id"]
            isOneToOne: false
            referencedRelation: "factura_series"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "facturas_sustituida_por_fkey"
            columns: ["sustituida_por"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "facturas_sustituye_a_fkey"
            columns: ["sustituye_a"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
        ]
      }
      folio_secuencias: {
        Row: {
          organization_id: string
          tipo: string
          ultimo_numero: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          organization_id: string
          tipo: string
          ultimo_numero?: number
          updated_at?: string
        }
        Update: {
          organization_id?: string
          tipo?: string
          ultimo_numero?: number
          updated_at?: string
        }
        Relationships: []
      }
      fx_traspasos: {
        Row: {
          abono: string
          actor: string
          acuse: Json | null
          cargo: string
          creado: string
          motivo: string | null
          organization_id: string
          peticion: string
          reversor: string | null
          revertido: string | null
          solicitud: string
          traspaso: string
          vista: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          abono: string
          actor: string
          acuse?: Json | null
          cargo: string
          creado?: string
          motivo?: string | null
          organization_id: string
          peticion: string
          reversor?: string | null
          revertido?: string | null
          solicitud: string
          traspaso: string
          vista: NonNullable<Json>
        }
        Update: {
          abono?: string
          actor?: string
          acuse?: Json | null
          cargo?: string
          creado?: string
          motivo?: string | null
          organization_id?: string
          peticion?: string
          reversor?: string | null
          revertido?: string | null
          solicitud?: string
          traspaso?: string
          vista?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "fx_traspasos_abono_fkey"
            columns: ["abono"]
            isOneToOne: false
            referencedRelation: "banco_evidencias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fx_traspasos_cargo_fkey"
            columns: ["cargo"]
            isOneToOne: false
            referencedRelation: "banco_evidencias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fx_traspasos_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fx_traspasos_traspaso_fkey"
            columns: ["traspaso"]
            isOneToOne: true
            referencedRelation: "traspasos_bancarios"
            referencedColumns: ["id"]
          },
        ]
      }
      idempotency_keys: {
        Row: {
          created_at: string
          fn: string
          hits: number
          key: string
          organization_id: string
          response: Json | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          fn: string
          hits?: number
          key: string
          organization_id: string
          response?: Json | null
          user_id: string
        }
        Update: {
          created_at?: string
          fn?: string
          hits?: number
          key?: string
          organization_id?: string
          response?: Json | null
          user_id?: string
        }
        Relationships: []
      }
      intentos_nota_credito_isr: {
        Row: {
          actor_id: string
          actualizado_at: string | null
          ambiente: Database["public"]["Enums"]["ambiente_facturapi"]
          creado_at: string
          esperado: NonNullable<Json>
          estado: string
          facturapi_id: string | null
          id: string
          nota_id: string
          organization_id: string
          resultado: Json | null
          uuid_fiscal: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          actualizado_at?: string | null
          ambiente: Database["public"]["Enums"]["ambiente_facturapi"]
          creado_at?: string
          esperado: NonNullable<Json>
          estado?: string
          facturapi_id?: string | null
          id?: string
          nota_id: string
          organization_id: string
          resultado?: Json | null
          uuid_fiscal?: string | null
        }
        Update: {
          actor_id?: string
          actualizado_at?: string | null
          ambiente?: Database["public"]["Enums"]["ambiente_facturapi"]
          creado_at?: string
          esperado?: NonNullable<Json>
          estado?: string
          facturapi_id?: string | null
          id?: string
          nota_id?: string
          organization_id?: string
          resultado?: Json | null
          uuid_fiscal?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "intentos_nota_credito_isr_nota_id_fkey"
            columns: ["nota_id"]
            isOneToOne: false
            referencedRelation: "factura_notas_credito"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "intentos_nota_credito_isr_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      intentos_rep_isr: {
        Row: {
          actor_id: string
          actualizado_at: string | null
          ambiente: Database["public"]["Enums"]["ambiente_facturapi"]
          creado_at: string
          esperado: NonNullable<Json>
          estado: string
          factura_id: string
          facturapi_id: string | null
          id: string
          id_anterior: string | null
          organization_id: string
          pago_id: string
          resultado: Json | null
          uuid_fiscal: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          actualizado_at?: string | null
          ambiente: Database["public"]["Enums"]["ambiente_facturapi"]
          creado_at?: string
          esperado: NonNullable<Json>
          estado?: string
          factura_id: string
          facturapi_id?: string | null
          id?: string
          id_anterior?: string | null
          organization_id: string
          pago_id: string
          resultado?: Json | null
          uuid_fiscal?: string | null
        }
        Update: {
          actor_id?: string
          actualizado_at?: string | null
          ambiente?: Database["public"]["Enums"]["ambiente_facturapi"]
          creado_at?: string
          esperado?: NonNullable<Json>
          estado?: string
          factura_id?: string
          facturapi_id?: string | null
          id?: string
          id_anterior?: string | null
          organization_id?: string
          pago_id?: string
          resultado?: Json | null
          uuid_fiscal?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "intentos_rep_isr_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "intentos_rep_isr_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "intentos_rep_isr_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "pagos_factura"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "intentos_rep_isr_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_rep_pendientes"
            referencedColumns: ["pago_id"]
          },
          {
            foreignKeyName: "intentos_rep_isr_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "v_reps_historico"
            referencedColumns: ["id"]
          },
        ]
      }
      intentos_timbrado_isr: {
        Row: {
          actor_id: string
          actualizado_at: string | null
          ambiente: string
          creado_at: string
          estado: string
          factura_id: string
          facturapi_id: string | null
          id: string
          organization_id: string
          prevalidacion: NonNullable<Json>
          resultado: Json | null
          uuid_fiscal: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          actualizado_at?: string | null
          ambiente: string
          creado_at?: string
          estado?: string
          factura_id: string
          facturapi_id?: string | null
          id?: string
          organization_id: string
          prevalidacion: NonNullable<Json>
          resultado?: Json | null
          uuid_fiscal?: string | null
        }
        Update: {
          actor_id?: string
          actualizado_at?: string | null
          ambiente?: string
          creado_at?: string
          estado?: string
          factura_id?: string
          facturapi_id?: string | null
          id?: string
          organization_id?: string
          prevalidacion?: NonNullable<Json>
          resultado?: Json | null
          uuid_fiscal?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "intentos_timbrado_isr_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "intentos_timbrado_isr_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_expediente: {
        Row: {
          autor: string
          beneficiario: string
          comprobante: string
          creado: string
          factura_id: string
          fin_servicio: string
          id: number
          identificacion: string
          notas: string
          pais: string
          remesa: string
          transporte: string
        }
        ComputedFields: never
        Insert: {
          autor: string
          beneficiario: string
          comprobante: string
          creado?: string
          factura_id: string
          fin_servicio: string
          id?: never
          identificacion: string
          notas: string
          pais: string
          remesa: string
          transporte: string
        }
        Update: {
          autor?: string
          beneficiario?: string
          comprobante?: string
          creado?: string
          factura_id?: string
          fin_servicio?: string
          id?: never
          identificacion?: string
          notas?: string
          pais?: string
          remesa?: string
          transporte?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_expediente_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "cxp_alertas_vencimiento"
            referencedColumns: ["proveedor_factura_id"]
          },
          {
            foreignKeyName: "invoice_expediente_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "proveedor_facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_expediente_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "v_proveedor_facturas_saldo"
            referencedColumns: ["proveedor_factura_id"]
          },
        ]
      }
      liquidaciones_broker: {
        Row: {
          aprobada_at: string | null
          aprobada_por: string | null
          broker_id: string
          creada_por: string | null
          created_at: string
          estado: string
          fecha_pago: string | null
          id: string
          organization_id: string
          periodo: string
          referencia: string | null
          total_mxn: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          aprobada_at?: string | null
          aprobada_por?: string | null
          broker_id: string
          creada_por?: string | null
          created_at?: string
          estado?: string
          fecha_pago?: string | null
          id?: string
          organization_id: string
          periodo: string
          referencia?: string | null
          total_mxn: number
          updated_at?: string
        }
        Update: {
          aprobada_at?: string | null
          aprobada_por?: string | null
          broker_id?: string
          creada_por?: string | null
          created_at?: string
          estado?: string
          fecha_pago?: string | null
          id?: string
          organization_id?: string
          periodo?: string
          referencia?: string | null
          total_mxn?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "liquidaciones_broker_broker_id_fkey"
            columns: ["broker_id"]
            isOneToOne: false
            referencedRelation: "crm_brokers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "liquidaciones_broker_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      liquidaciones_comision: {
        Row: {
          aprobada_at: string | null
          aprobada_por: string | null
          cancelada_at: string | null
          cancelada_por: string | null
          creada_por: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          estado: string
          fecha_pago: string | null
          id: string
          metodo_pago: string | null
          motivo_cancelacion: string | null
          notas: string | null
          organization_id: string
          periodo: string
          referencia: string | null
          total_mxn: number
          updated_at: string
          vendedora_id: string
        }
        ComputedFields: never
        Insert: {
          aprobada_at?: string | null
          aprobada_por?: string | null
          cancelada_at?: string | null
          cancelada_por?: string | null
          creada_por?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          estado?: string
          fecha_pago?: string | null
          id?: string
          metodo_pago?: string | null
          motivo_cancelacion?: string | null
          notas?: string | null
          organization_id: string
          periodo: string
          referencia?: string | null
          total_mxn?: number
          updated_at?: string
          vendedora_id: string
        }
        Update: {
          aprobada_at?: string | null
          aprobada_por?: string | null
          cancelada_at?: string | null
          cancelada_por?: string | null
          creada_por?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          estado?: string
          fecha_pago?: string | null
          id?: string
          metodo_pago?: string | null
          motivo_cancelacion?: string | null
          notas?: string | null
          organization_id?: string
          periodo?: string
          referencia?: string | null
          total_mxn?: number
          updated_at?: string
          vendedora_id?: string
        }
        Relationships: []
      }
      lp_admin_alerts: {
        Row: {
          code: string
          id: number
          opened_at: string
          org: string
          resolved_at: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          id?: never
          opened_at?: string
          org: string
          resolved_at?: string | null
        }
        Update: {
          code?: string
          id?: never
          opened_at?: string
          org?: string
          resolved_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lp_admin_alerts_org_fkey"
            columns: ["org"]
            isOneToOne: false
            referencedRelation: "lp_connections"
            referencedColumns: ["org"]
          },
        ]
      }
      lp_admin_log: {
        Row: {
          action: string
          actor: string
          created_at: string
          org: string
          reason: string
          request_id: string
          retried: number
          revision: number
        }
        ComputedFields: never
        Insert: {
          action: string
          actor: string
          created_at?: string
          org: string
          reason: string
          request_id: string
          retried?: number
          revision: number
        }
        Update: {
          action?: string
          actor?: string
          created_at?: string
          org?: string
          reason?: string
          request_id?: string
          retried?: number
          revision?: number
        }
        Relationships: [
          {
            foreignKeyName: "lp_admin_log_org_fkey"
            columns: ["org"]
            isOneToOne: false
            referencedRelation: "lp_connections"
            referencedColumns: ["org"]
          },
        ]
      }
      lp_bank_pulse: {
        Row: {
          binding: string
          challenge: string | null
          endpoint_hash: string
          expires_at: string | null
          org: string
          request_id: number | null
          singleton: boolean
        }
        ComputedFields: never
        Insert: {
          binding: string
          challenge?: string | null
          endpoint_hash: string
          expires_at?: string | null
          org: string
          request_id?: number | null
          singleton?: boolean
        }
        Update: {
          binding?: string
          challenge?: string | null
          endpoint_hash?: string
          expires_at?: string | null
          org?: string
          request_id?: number | null
          singleton?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "lp_bank_pulse_org_fkey"
            columns: ["org"]
            isOneToOne: false
            referencedRelation: "lp_connections"
            referencedColumns: ["org"]
          },
        ]
      }
      lp_before_cancellation: {
        Row: {
          kind: string
          org: string
          original: NonNullable<Json>
          source: string
        }
        ComputedFields: never
        Insert: {
          kind: string
          org: string
          original: NonNullable<Json>
          source: string
        }
        Update: {
          kind?: string
          org?: string
          original?: NonNullable<Json>
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "lp_before_cancellation_org_fkey"
            columns: ["org"]
            isOneToOne: false
            referencedRelation: "lp_connections"
            referencedColumns: ["org"]
          },
        ]
      }
      lp_connections: {
        Row: {
          company: string | null
          conciliacion_2027: boolean
          credential: string | null
          cursor_seq: number
          cutoff: string
          error_code: string | null
          history_month: string | null
          last_attempt_at: string | null
          last_contact_at: string | null
          last_success_at: string | null
          modified_at: string
          modified_by: string | null
          observed_since: string
          org: string
          recovery_id: string | null
          remote_blocked: number | null
          remote_pending: number | null
          remote_rejected: number | null
          remote_suspended: boolean
          requested_cutoff: string | null
          revision: number
          rfc: string
          state: string
          suspended: boolean
        }
        ComputedFields: never
        Insert: {
          company?: string | null
          conciliacion_2027?: boolean
          credential?: string | null
          cursor_seq?: number
          cutoff: string
          error_code?: string | null
          history_month?: string | null
          last_attempt_at?: string | null
          last_contact_at?: string | null
          last_success_at?: string | null
          modified_at?: string
          modified_by?: string | null
          observed_since?: string
          org: string
          recovery_id?: string | null
          remote_blocked?: number | null
          remote_pending?: number | null
          remote_rejected?: number | null
          remote_suspended?: boolean
          requested_cutoff?: string | null
          revision?: number
          rfc: string
          state: string
          suspended?: boolean
        }
        Update: {
          company?: string | null
          conciliacion_2027?: boolean
          credential?: string | null
          cursor_seq?: number
          cutoff?: string
          error_code?: string | null
          history_month?: string | null
          last_attempt_at?: string | null
          last_contact_at?: string | null
          last_success_at?: string | null
          modified_at?: string
          modified_by?: string | null
          observed_since?: string
          org?: string
          recovery_id?: string | null
          remote_blocked?: number | null
          remote_pending?: number | null
          remote_rejected?: number | null
          remote_suspended?: boolean
          requested_cutoff?: string | null
          revision?: number
          rfc?: string
          state?: string
          suspended?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "lp_connections_org_fkey"
            columns: ["org"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      lp_exception_steps: {
        Row: {
          event_id: string
          history_id: number
          observed_status: string
          org: string
          owner_id: string | null
          stage: string
        }
        ComputedFields: never
        Insert: {
          event_id: string
          history_id: number
          observed_status: string
          org: string
          owner_id?: string | null
          stage: string
        }
        Update: {
          event_id?: string
          history_id?: number
          observed_status?: string
          org?: string
          owner_id?: string | null
          stage?: string
        }
        Relationships: [
          {
            foreignKeyName: "lp_exception_steps_history_id_fkey"
            columns: ["history_id"]
            isOneToOne: true
            referencedRelation: "lp_history"
            referencedColumns: ["id"]
          },
        ]
      }
      lp_history: {
        Row: {
          action: string
          actor: string | null
          created_at: string
          event_id: string | null
          id: number
          org: string
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor?: string | null
          created_at?: string
          event_id?: string | null
          id?: never
          org: string
          reason?: string | null
        }
        Update: {
          action?: string
          actor?: string | null
          created_at?: string
          event_id?: string | null
          id?: never
          org?: string
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lp_history_org_fkey"
            columns: ["org"]
            isOneToOne: false
            referencedRelation: "lp_connections"
            referencedColumns: ["org"]
          },
        ]
      }
      lp_outbox: {
        Row: {
          attempts: number
          created_at: string
          history_month: string | null
          id: string
          kind: string
          next_attempt: string
          org: string
          payload: Json | null
          poliza_id: string | null
          reason: string | null
          seq: number
          source: string
          source_digest: string | null
          status: string
          version: number
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          history_month?: string | null
          id?: string
          kind: string
          next_attempt?: string
          org: string
          payload?: Json | null
          poliza_id?: string | null
          reason?: string | null
          seq?: number
          source: string
          source_digest?: string | null
          status?: string
          version?: never
        }
        Update: {
          attempts?: number
          created_at?: string
          history_month?: string | null
          id?: string
          kind?: string
          next_attempt?: string
          org?: string
          payload?: Json | null
          poliza_id?: string | null
          reason?: string | null
          seq?: number
          source?: string
          source_digest?: string | null
          status?: string
          version?: never
        }
        Relationships: [
          {
            foreignKeyName: "lp_outbox_org_fkey"
            columns: ["org"]
            isOneToOne: false
            referencedRelation: "lp_connections"
            referencedColumns: ["org"]
          },
        ]
      }
      lp_supplier_credit_ends: {
        Row: {
          effective: string
          note_id: string
          org: string
          was_applied: boolean
        }
        ComputedFields: never
        Insert: {
          effective: string
          note_id: string
          org: string
          was_applied: boolean
        }
        Update: {
          effective?: string
          note_id?: string
          org?: string
          was_applied?: boolean
        }
        Relationships: []
      }
      mcp_accesos: {
        Row: {
          creado: string
          huella: string
          id: string
          modo: string
          nombre: string
          org: string
          perfil: NonNullable<Json>
          persona: string
          preparar: boolean
          renovacion_de: string | null
          rep_agrupado: boolean
          rep_fiscal: boolean
          revocado: string | null
          ultimo_uso: string | null
          vence: string
          _mcp_rep_habilitado: boolean | null
          _rep_agrupado_habilitado: boolean | null
        }
        ComputedFields: "_mcp_rep_habilitado" | "_rep_agrupado_habilitado"
        Insert: {
          creado?: string
          huella: string
          id?: string
          modo?: string
          nombre?: string
          org: string
          perfil: NonNullable<Json>
          persona: string
          preparar: boolean
          renovacion_de?: string | null
          rep_agrupado?: boolean
          rep_fiscal?: boolean
          revocado?: string | null
          ultimo_uso?: string | null
          vence: string
        }
        Update: {
          creado?: string
          huella?: string
          id?: string
          modo?: string
          nombre?: string
          org?: string
          perfil?: NonNullable<Json>
          persona?: string
          preparar?: boolean
          renovacion_de?: string | null
          rep_agrupado?: boolean
          rep_fiscal?: boolean
          revocado?: string | null
          ultimo_uso?: string | null
          vence?: string
        }
        Relationships: [
          {
            foreignKeyName: "mcp_accesos_org_fkey"
            columns: ["org"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mcp_accesos_renovacion_de_fkey"
            columns: ["renovacion_de"]
            isOneToOne: false
            referencedRelation: "mcp_accesos"
            referencedColumns: ["id"]
          },
        ]
      }
      mcp_oauth_accesos: {
        Row: {
          acceso: string
          client_id: string
          issuer: string
          subject: string
        }
        ComputedFields: never
        Insert: {
          acceso: string
          client_id: string
          issuer: string
          subject: string
        }
        Update: {
          acceso?: string
          client_id?: string
          issuer?: string
          subject?: string
        }
        Relationships: [
          {
            foreignKeyName: "mcp_oauth_accesos_acceso_fkey"
            columns: ["acceso"]
            isOneToOne: true
            referencedRelation: "mcp_accesos"
            referencedColumns: ["id"]
          },
        ]
      }
      mcp_propuestas_rep: {
        Row: {
          acceso: string
          clave: string
          creado: string
          cuenta: string
          fiscal: Json | null
          id: string
          organization_id: string
          original: string
          pago_id: string
          revision: string
          vence: string
          version_banco: string
          version_pago: string
        }
        ComputedFields: never
        Insert: {
          acceso: string
          clave: string
          creado?: string
          cuenta: string
          fiscal?: Json | null
          id?: string
          organization_id: string
          original: string
          pago_id: string
          revision: string
          vence: string
          version_banco: string
          version_pago: string
        }
        Update: {
          acceso?: string
          clave?: string
          creado?: string
          cuenta?: string
          fiscal?: Json | null
          id?: string
          organization_id?: string
          original?: string
          pago_id?: string
          revision?: string
          vence?: string
          version_banco?: string
          version_pago?: string
        }
        Relationships: [
          {
            foreignKeyName: "mcp_propuestas_rep_acceso_fkey"
            columns: ["acceso"]
            isOneToOne: false
            referencedRelation: "mcp_accesos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mcp_propuestas_rep_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "pagos_factura"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mcp_propuestas_rep_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_rep_pendientes"
            referencedColumns: ["pago_id"]
          },
          {
            foreignKeyName: "mcp_propuestas_rep_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "v_reps_historico"
            referencedColumns: ["id"]
          },
        ]
      }
      mcp_solicitudes: {
        Row: {
          acceso: string
          acuse: Json | null
          clave: string
          creada: string
          cuenta: string
          datos: NonNullable<Json>
          id: string
          org: string
          persona: string
          resumen: NonNullable<Json>
          vence: string
          version: string
          _ag18_ejecutar: Json | null
          _mcp_aplicar: Json | null
          _mcp_aplicar_0220: Json | null
          _mcp_aplicar_revision_individual: Json | null
        }
        ComputedFields:
          | "_ag18_ejecutar"
          | "_mcp_aplicar"
          | "_mcp_aplicar_0220"
          | "_mcp_aplicar_revision_individual"
        Insert: {
          acceso: string
          acuse?: Json | null
          clave: string
          creada?: string
          cuenta: string
          datos: NonNullable<Json>
          id?: string
          org: string
          persona: string
          resumen: NonNullable<Json>
          vence: string
          version: string
        }
        Update: {
          acceso?: string
          acuse?: Json | null
          clave?: string
          creada?: string
          cuenta?: string
          datos?: NonNullable<Json>
          id?: string
          org?: string
          persona?: string
          resumen?: NonNullable<Json>
          vence?: string
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "mcp_solicitudes_acceso_fkey"
            columns: ["acceso"]
            isOneToOne: false
            referencedRelation: "mcp_accesos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mcp_solicitudes_cuenta_fkey"
            columns: ["cuenta"]
            isOneToOne: false
            referencedRelation: "cuentas_bancarias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mcp_solicitudes_org_fkey"
            columns: ["org"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      nav_events: {
        Row: {
          created_at: string
          id: string
          item_title: string
          item_url: string
          organization_id: string
          role: string | null
          section_label: string | null
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          item_title: string
          item_url: string
          organization_id?: string
          role?: string | null
          section_label?: string | null
          source: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          item_title?: string
          item_url?: string
          organization_id?: string
          role?: string | null
          section_label?: string | null
          source?: string
          user_id?: string
        }
        Relationships: []
      }
      navieras: {
        Row: {
          activo: boolean
          code: string
          created_at: string
          id: string
          name: string
          tracking_url_template: string | null
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          code: string
          created_at?: string
          id?: string
          name: string
          tracking_url_template?: string | null
        }
        Update: {
          activo?: boolean
          code?: string
          created_at?: string
          id?: string
          name?: string
          tracking_url_template?: string | null
        }
        Relationships: []
      }
      notas_embarque: {
        Row: {
          contenido: string
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          embarque_id: string
          fecha: string
          id: string
          organization_id: string
          tipo: Database["public"]["Enums"]["tipo_nota"]
          updated_at: string | null
          usuario: string
        }
        ComputedFields: never
        Insert: {
          contenido: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          embarque_id: string
          fecha?: string
          id?: string
          organization_id?: string
          tipo?: Database["public"]["Enums"]["tipo_nota"]
          updated_at?: string | null
          usuario?: string
        }
        Update: {
          contenido?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          embarque_id?: string
          fecha?: string
          id?: string
          organization_id?: string
          tipo?: Database["public"]["Enums"]["tipo_nota"]
          updated_at?: string | null
          usuario?: string
        }
        Relationships: [
          {
            foreignKeyName: "notas_embarque_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notas_embarque_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      notificaciones_cliente: {
        Row: {
          cliente_id: string
          created_at: string
          embarque_id: string | null
          factura_id: string | null
          id: string
          leida_at: string | null
          mensaje: string
          organization_id: string
          tipo: string
          titulo: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          cliente_id: string
          created_at?: string
          embarque_id?: string | null
          factura_id?: string | null
          id?: string
          leida_at?: string | null
          mensaje?: string
          organization_id?: string
          tipo: string
          titulo: string
          url?: string | null
        }
        Update: {
          cliente_id?: string
          created_at?: string
          embarque_id?: string | null
          factura_id?: string | null
          id?: string
          leida_at?: string | null
          mensaje?: string
          organization_id?: string
          tipo?: string
          titulo?: string
          url?: string | null
        }
        Relationships: []
      }
      notificaciones_internas: {
        Row: {
          created_at: string
          enlace: string | null
          entidad_id: string | null
          entidad_tipo: string | null
          id: string
          leida: boolean
          leida_at: string | null
          mensaje: string
          organization_id: string
          tipo: string
          titulo: string
          usuario_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enlace?: string | null
          entidad_id?: string | null
          entidad_tipo?: string | null
          id?: string
          leida?: boolean
          leida_at?: string | null
          mensaje: string
          organization_id: string
          tipo: string
          titulo: string
          usuario_id: string
        }
        Update: {
          created_at?: string
          enlace?: string | null
          entidad_id?: string | null
          entidad_tipo?: string | null
          id?: string
          leida?: boolean
          leida_at?: string | null
          mensaje?: string
          organization_id?: string
          tipo?: string
          titulo?: string
          usuario_id?: string
        }
        Relationships: []
      }
      organization_members: {
        Row: {
          created_at: string | null
          id: string
          organization_id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          organization_id: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          organization_id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          activo: boolean | null
          created_at: string | null
          direccion: string | null
          id: string
          logo_url: string | null
          moneda_preferida: string
          nombre: string
          onboarding_completado: boolean
          plan: string | null
          rfc: string | null
          sat_barrido_fecha: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          activo?: boolean | null
          created_at?: string | null
          direccion?: string | null
          id?: string
          logo_url?: string | null
          moneda_preferida?: string
          nombre: string
          onboarding_completado?: boolean
          plan?: string | null
          rfc?: string | null
          sat_barrido_fecha?: string | null
          updated_at?: string | null
        }
        Update: {
          activo?: boolean | null
          created_at?: string | null
          direccion?: string | null
          id?: string
          logo_url?: string | null
          moneda_preferida?: string
          nombre?: string
          onboarding_completado?: boolean
          plan?: string | null
          rfc?: string | null
          sat_barrido_fecha?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      pagos_factura: {
        Row: {
          ambiente: Database["public"]["Enums"]["ambiente_facturapi"] | null
          client_request_id: string | null
          created_at: string
          created_by: string | null
          cuenta_bancaria_id: string | null
          deleted_at: string | null
          deleted_by: string | null
          diferencia_cambiaria_mxn: number
          embarque_id: string | null
          estado_rep: string
          factura_id: string
          facturapi_rep_claim_at: string | null
          facturapi_rep_id: string | null
          facturapi_rep_pendiente_at: string | null
          facturapi_rep_pendiente_id: string | null
          fecha_pago: string
          folio_rep: number | null
          forma_pago: string
          id: string
          lote_id: string | null
          moneda: Database["public"]["Enums"]["moneda"]
          monto: number
          monto_aplicado_factura: number
          notas: string
          ordenante_distinto: boolean
          ordenante_nombre: string | null
          ordenante_rfc: string | null
          organization_id: string
          refacturacion_id: string | null
          referencia: string
          rep_cancelado_en: string | null
          rep_cancelado_facturapi_id: string | null
          rep_cancelado_uuid: string | null
          rep_cancellation_status: string
          rep_error: string | null
          rep_motivo_cancel: string | null
          rep_pdf_url: string | null
          rep_reconciliacion_checked_at: string | null
          rep_xml_backup_path: string | null
          rep_xml_url: string | null
          ret_isr: number
          ret_iva: number
          serie_rep: string | null
          timbrado_rep_en: string | null
          timbrado_rep_por: string | null
          tipo_cambio: number
          updated_at: string
          uuid_rep: string | null
          _mcp_rep_banco: Json | null
          _refact_validar_abono: undefined | null
        }
        ComputedFields: "_mcp_rep_banco" | "_refact_validar_abono"
        Insert: {
          ambiente?: Database["public"]["Enums"]["ambiente_facturapi"] | null
          client_request_id?: string | null
          created_at?: string
          created_by?: string | null
          cuenta_bancaria_id?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          diferencia_cambiaria_mxn?: number
          embarque_id?: string | null
          estado_rep?: string
          factura_id: string
          facturapi_rep_claim_at?: string | null
          facturapi_rep_id?: string | null
          facturapi_rep_pendiente_at?: string | null
          facturapi_rep_pendiente_id?: string | null
          fecha_pago: string
          folio_rep?: number | null
          forma_pago?: string
          id?: string
          lote_id?: string | null
          moneda?: Database["public"]["Enums"]["moneda"]
          monto: number
          monto_aplicado_factura: number
          notas?: string
          ordenante_distinto?: boolean
          ordenante_nombre?: string | null
          ordenante_rfc?: string | null
          organization_id?: string
          refacturacion_id?: string | null
          referencia?: string
          rep_cancelado_en?: string | null
          rep_cancelado_facturapi_id?: string | null
          rep_cancelado_uuid?: string | null
          rep_cancellation_status?: string
          rep_error?: string | null
          rep_motivo_cancel?: string | null
          rep_pdf_url?: string | null
          rep_reconciliacion_checked_at?: string | null
          rep_xml_backup_path?: string | null
          rep_xml_url?: string | null
          ret_isr?: number
          ret_iva?: number
          serie_rep?: string | null
          timbrado_rep_en?: string | null
          timbrado_rep_por?: string | null
          tipo_cambio?: number
          updated_at?: string
          uuid_rep?: string | null
        }
        Update: {
          ambiente?: Database["public"]["Enums"]["ambiente_facturapi"] | null
          client_request_id?: string | null
          created_at?: string
          created_by?: string | null
          cuenta_bancaria_id?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          diferencia_cambiaria_mxn?: number
          embarque_id?: string | null
          estado_rep?: string
          factura_id?: string
          facturapi_rep_claim_at?: string | null
          facturapi_rep_id?: string | null
          facturapi_rep_pendiente_at?: string | null
          facturapi_rep_pendiente_id?: string | null
          fecha_pago?: string
          folio_rep?: number | null
          forma_pago?: string
          id?: string
          lote_id?: string | null
          moneda?: Database["public"]["Enums"]["moneda"]
          monto?: number
          monto_aplicado_factura?: number
          notas?: string
          ordenante_distinto?: boolean
          ordenante_nombre?: string | null
          ordenante_rfc?: string | null
          organization_id?: string
          refacturacion_id?: string | null
          referencia?: string
          rep_cancelado_en?: string | null
          rep_cancelado_facturapi_id?: string | null
          rep_cancelado_uuid?: string | null
          rep_cancellation_status?: string
          rep_error?: string | null
          rep_motivo_cancel?: string | null
          rep_pdf_url?: string | null
          rep_reconciliacion_checked_at?: string | null
          rep_xml_backup_path?: string | null
          rep_xml_url?: string | null
          ret_isr?: number
          ret_iva?: number
          serie_rep?: string | null
          timbrado_rep_en?: string | null
          timbrado_rep_por?: string | null
          tipo_cambio?: number
          updated_at?: string
          uuid_rep?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pagos_factura_cuenta_bancaria_id_fkey"
            columns: ["cuenta_bancaria_id"]
            isOneToOne: false
            referencedRelation: "cuentas_bancarias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagos_factura_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagos_factura_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagos_factura_lote_id_fkey"
            columns: ["lote_id"]
            isOneToOne: false
            referencedRelation: "pagos_factura_lote"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagos_factura_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagos_factura_refacturacion_fk"
            columns: ["refacturacion_id"]
            isOneToOne: false
            referencedRelation: "refacturaciones"
            referencedColumns: ["id"]
          },
        ]
      }
      pagos_factura_lote: {
        Row: {
          cliente_id: string
          created_at: string
          created_by: string | null
          cuenta_bancaria_id: string | null
          deleted_at: string | null
          deleted_by: string | null
          fecha_pago: string
          forma_pago: string
          id: string
          moneda: Database["public"]["Enums"]["moneda"]
          monto_total: number
          notas: string
          organization_id: string
          referencia: string
          tipo_cambio_usd: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cliente_id: string
          created_at?: string
          created_by?: string | null
          cuenta_bancaria_id?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          fecha_pago?: string
          forma_pago?: string
          id?: string
          moneda: Database["public"]["Enums"]["moneda"]
          monto_total: number
          notas?: string
          organization_id: string
          referencia?: string
          tipo_cambio_usd?: number | null
          updated_at?: string
        }
        Update: {
          cliente_id?: string
          created_at?: string
          created_by?: string | null
          cuenta_bancaria_id?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          fecha_pago?: string
          forma_pago?: string
          id?: string
          moneda?: Database["public"]["Enums"]["moneda"]
          monto_total?: number
          notas?: string
          organization_id?: string
          referencia?: string
          tipo_cambio_usd?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pagos_factura_lote_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagos_factura_lote_cuenta_bancaria_id_fkey"
            columns: ["cuenta_bancaria_id"]
            isOneToOne: false
            referencedRelation: "cuentas_bancarias"
            referencedColumns: ["id"]
          },
        ]
      }
      pagos_proveedor: {
        Row: {
          client_request_id: string | null
          created_at: string
          created_by: string | null
          cuenta_bancaria_id: string | null
          deleted_at: string | null
          deleted_by: string | null
          diferencia_cambiaria_mxn: number | null
          es_ajuste: boolean
          es_anticipo_aplicado: boolean
          fecha_pago: string
          id: string
          lote_id: string | null
          metodo_pago: string
          moneda: Database["public"]["Enums"]["moneda"]
          monto: number
          monto_en_moneda_factura: number | null
          motivo_ajuste: string | null
          notas: string
          organization_id: string
          proveedor_factura_id: string
          referencia: string
          tipo_cambio_usd: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          client_request_id?: string | null
          created_at?: string
          created_by?: string | null
          cuenta_bancaria_id?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          diferencia_cambiaria_mxn?: number | null
          es_ajuste?: boolean
          es_anticipo_aplicado?: boolean
          fecha_pago?: string
          id?: string
          lote_id?: string | null
          metodo_pago?: string
          moneda?: Database["public"]["Enums"]["moneda"]
          monto?: number
          monto_en_moneda_factura?: number | null
          motivo_ajuste?: string | null
          notas?: string
          organization_id?: string
          proveedor_factura_id: string
          referencia?: string
          tipo_cambio_usd?: number | null
          updated_at?: string
        }
        Update: {
          client_request_id?: string | null
          created_at?: string
          created_by?: string | null
          cuenta_bancaria_id?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          diferencia_cambiaria_mxn?: number | null
          es_ajuste?: boolean
          es_anticipo_aplicado?: boolean
          fecha_pago?: string
          id?: string
          lote_id?: string | null
          metodo_pago?: string
          moneda?: Database["public"]["Enums"]["moneda"]
          monto?: number
          monto_en_moneda_factura?: number | null
          motivo_ajuste?: string | null
          notas?: string
          organization_id?: string
          proveedor_factura_id?: string
          referencia?: string
          tipo_cambio_usd?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pagos_proveedor_cuenta_bancaria_id_fkey"
            columns: ["cuenta_bancaria_id"]
            isOneToOne: false
            referencedRelation: "cuentas_bancarias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagos_proveedor_lote_id_fkey"
            columns: ["lote_id"]
            isOneToOne: false
            referencedRelation: "pagos_proveedor_lote"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagos_proveedor_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagos_proveedor_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "cxp_alertas_vencimiento"
            referencedColumns: ["proveedor_factura_id"]
          },
          {
            foreignKeyName: "pagos_proveedor_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "proveedor_facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagos_proveedor_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "v_proveedor_facturas_saldo"
            referencedColumns: ["proveedor_factura_id"]
          },
        ]
      }
      pagos_proveedor_lote: {
        Row: {
          created_at: string
          created_by: string | null
          cuenta_bancaria_id: string | null
          deleted_at: string | null
          deleted_by: string | null
          fecha_pago: string
          id: string
          metodo_pago: string
          moneda: Database["public"]["Enums"]["moneda"]
          monto_total: number
          notas: string
          organization_id: string
          proveedor_id: string
          referencia: string
          tipo_cambio_usd: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          cuenta_bancaria_id?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          fecha_pago?: string
          id?: string
          metodo_pago?: string
          moneda: Database["public"]["Enums"]["moneda"]
          monto_total: number
          notas?: string
          organization_id: string
          proveedor_id: string
          referencia?: string
          tipo_cambio_usd?: number | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          cuenta_bancaria_id?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          fecha_pago?: string
          id?: string
          metodo_pago?: string
          moneda?: Database["public"]["Enums"]["moneda"]
          monto_total?: number
          notas?: string
          organization_id?: string
          proveedor_id?: string
          referencia?: string
          tipo_cambio_usd?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pagos_proveedor_lote_cuenta_bancaria_id_fkey"
            columns: ["cuenta_bancaria_id"]
            isOneToOne: false
            referencedRelation: "cuentas_bancarias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagos_proveedor_lote_proveedor_id_fkey"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
        ]
      }
      perfiles_fiscales_emisor: {
        Row: {
          ambiente: string
          codigo_postal: string | null
          confirmado_at: string | null
          confirmado_por: string | null
          credenciales_actualizadas_at: string
          facturapi_org_id: string
          id: string
          organization_id: string
          origen: string
          razon_social: string | null
          regimen_fiscal: string | null
          rfc: string | null
          sincronizado_at: string
          sincronizado_por: string
          tipo_persona: string | null
          version: number
          vigente_desde: string | null
        }
        ComputedFields: never
        Insert: {
          ambiente: string
          codigo_postal?: string | null
          confirmado_at?: string | null
          confirmado_por?: string | null
          credenciales_actualizadas_at: string
          facturapi_org_id: string
          id?: string
          organization_id: string
          origen?: string
          razon_social?: string | null
          regimen_fiscal?: string | null
          rfc?: string | null
          sincronizado_at?: string
          sincronizado_por: string
          tipo_persona?: string | null
          version: number
          vigente_desde?: string | null
        }
        Update: {
          ambiente?: string
          codigo_postal?: string | null
          confirmado_at?: string | null
          confirmado_por?: string | null
          credenciales_actualizadas_at?: string
          facturapi_org_id?: string
          id?: string
          organization_id?: string
          origen?: string
          razon_social?: string | null
          regimen_fiscal?: string | null
          rfc?: string | null
          sincronizado_at?: string
          sincronizado_por?: string
          tipo_persona?: string | null
          version?: number
          vigente_desde?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "perfiles_fiscales_emisor_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      planes: {
        Row: {
          activo: boolean
          almacenamiento_mb: number
          created_at: string | null
          id: string
          max_embarques_mes: number
          max_usuarios: number
          nombre: string
          precio_mensual: number
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          almacenamiento_mb?: number
          created_at?: string | null
          id?: string
          max_embarques_mes?: number
          max_usuarios?: number
          nombre: string
          precio_mensual?: number
        }
        Update: {
          activo?: boolean
          almacenamiento_mb?: number
          created_at?: string | null
          id?: string
          max_embarques_mes?: number
          max_usuarios?: number
          nombre?: string
          precio_mensual?: number
        }
        Relationships: []
      }
      presupuesto_categorias: {
        Row: {
          activa: boolean
          created_at: string
          id: string
          nombre: string
          orden: number
          organization_id: string
          tipo_contable: Database["public"]["Enums"]["tipo_contable_categoria"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activa?: boolean
          created_at?: string
          id?: string
          nombre: string
          orden?: number
          organization_id?: string
          tipo_contable?: Database["public"]["Enums"]["tipo_contable_categoria"]
          updated_at?: string
        }
        Update: {
          activa?: boolean
          created_at?: string
          id?: string
          nombre?: string
          orden?: number
          organization_id?: string
          tipo_contable?: Database["public"]["Enums"]["tipo_contable_categoria"]
          updated_at?: string
        }
        Relationships: []
      }
      presupuesto_mensual: {
        Row: {
          categoria_id: string
          creado_por: string | null
          created_at: string
          id: string
          monto_mxn: number
          notas: string | null
          organization_id: string
          periodo: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          categoria_id: string
          creado_por?: string | null
          created_at?: string
          id?: string
          monto_mxn?: number
          notas?: string | null
          organization_id?: string
          periodo: string
          updated_at?: string
        }
        Update: {
          categoria_id?: string
          creado_por?: string | null
          created_at?: string
          id?: string
          monto_mxn?: number
          notas?: string | null
          organization_id?: string
          periodo?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "presupuesto_mensual_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "presupuesto_categorias"
            referencedColumns: ["id"]
          },
        ]
      }
      proforma_conceptos_consolidados: {
        Row: {
          aplica_iva: boolean
          cantidad: number
          contenedor: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          descripcion: string
          embarque_id: string | null
          evaluacion_fiscal: Json | null
          id: string
          iva: number
          linaje_fiscal: Json | null
          moneda: Database["public"]["Enums"]["moneda"]
          monto_ret_isr: number | null
          organization_id: string
          precio_unitario: number
          proforma_id: string
          tasa_iva_aplicada: number | null
          tasa_ret_isr: number | null
          tipo_contenedor: string | null
          tipo_iva: string | null
          total: number
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          aplica_iva?: boolean
          cantidad?: number
          contenedor?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          descripcion: string
          embarque_id?: string | null
          evaluacion_fiscal?: Json | null
          id?: string
          iva?: number
          linaje_fiscal?: Json | null
          moneda?: Database["public"]["Enums"]["moneda"]
          monto_ret_isr?: number | null
          organization_id?: string
          precio_unitario?: number
          proforma_id: string
          tasa_iva_aplicada?: number | null
          tasa_ret_isr?: number | null
          tipo_contenedor?: string | null
          tipo_iva?: string | null
          total?: number
          updated_at?: string | null
        }
        Update: {
          aplica_iva?: boolean
          cantidad?: number
          contenedor?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          descripcion?: string
          embarque_id?: string | null
          evaluacion_fiscal?: Json | null
          id?: string
          iva?: number
          linaje_fiscal?: Json | null
          moneda?: Database["public"]["Enums"]["moneda"]
          monto_ret_isr?: number | null
          organization_id?: string
          precio_unitario?: number
          proforma_id?: string
          tasa_iva_aplicada?: number | null
          tasa_ret_isr?: number | null
          tipo_contenedor?: string | null
          tipo_iva?: string | null
          total?: number
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pcc_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pcc_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proforma_conceptos_consolidados_proforma_id_fkey"
            columns: ["proforma_id"]
            isOneToOne: false
            referencedRelation: "proformas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proforma_conceptos_consolidados_proforma_id_fkey"
            columns: ["proforma_id"]
            isOneToOne: false
            referencedRelation: "v_proforma_factura_link"
            referencedColumns: ["proforma_id"]
          },
        ]
      }
      proforma_email_intentos: {
        Row: {
          contenido: NonNullable<Json>
          id: string
          proforma_id: string
          reserva: string | null
          reserva_hasta: string | null
          resultado: Json | null
          solicitud: NonNullable<Json>
          usuario_id: string
        }
        ComputedFields: never
        Insert: {
          contenido: NonNullable<Json>
          id: string
          proforma_id: string
          reserva?: string | null
          reserva_hasta?: string | null
          resultado?: Json | null
          solicitud: NonNullable<Json>
          usuario_id: string
        }
        Update: {
          contenido?: NonNullable<Json>
          id?: string
          proforma_id?: string
          reserva?: string | null
          reserva_hasta?: string | null
          resultado?: Json | null
          solicitud?: NonNullable<Json>
          usuario_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "proforma_email_intentos_proforma_id_fkey"
            columns: ["proforma_id"]
            isOneToOne: false
            referencedRelation: "proformas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proforma_email_intentos_proforma_id_fkey"
            columns: ["proforma_id"]
            isOneToOne: false
            referencedRelation: "v_proforma_factura_link"
            referencedColumns: ["proforma_id"]
          },
        ]
      }
      proforma_envios: {
        Row: {
          asunto: string | null
          cc: NonNullable<Json>
          created_at: string
          destinatarios: NonNullable<Json>
          enviado_por: string | null
          error: string | null
          estado: string
          id: string
          mensaje: string | null
          organization_id: string
          pdf_link_publico: string | null
          pdf_storage_path: string | null
          proforma_id: string
          snapshot_totales: Json | null
        }
        ComputedFields: never
        Insert: {
          asunto?: string | null
          cc?: NonNullable<Json>
          created_at?: string
          destinatarios?: NonNullable<Json>
          enviado_por?: string | null
          error?: string | null
          estado?: string
          id?: string
          mensaje?: string | null
          organization_id: string
          pdf_link_publico?: string | null
          pdf_storage_path?: string | null
          proforma_id: string
          snapshot_totales?: Json | null
        }
        Update: {
          asunto?: string | null
          cc?: NonNullable<Json>
          created_at?: string
          destinatarios?: NonNullable<Json>
          enviado_por?: string | null
          error?: string | null
          estado?: string
          id?: string
          mensaje?: string | null
          organization_id?: string
          pdf_link_publico?: string | null
          pdf_storage_path?: string | null
          proforma_id?: string
          snapshot_totales?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "proforma_envios_proforma_id_fkey"
            columns: ["proforma_id"]
            isOneToOne: false
            referencedRelation: "proformas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proforma_envios_proforma_id_fkey"
            columns: ["proforma_id"]
            isOneToOne: false
            referencedRelation: "v_proforma_factura_link"
            referencedColumns: ["proforma_id"]
          },
        ]
      }
      proforma_liberaciones_portal: {
        Row: {
          organization_id: string
          proforma_id: string
          transaccion: number
        }
        ComputedFields: never
        Insert: {
          organization_id: string
          proforma_id: string
          transaccion: number
        }
        Update: {
          organization_id?: string
          proforma_id?: string
          transaccion?: number
        }
        Relationships: [
          {
            foreignKeyName: "proforma_liberaciones_portal_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proforma_liberaciones_portal_proforma_id_fkey"
            columns: ["proforma_id"]
            isOneToOne: false
            referencedRelation: "proformas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proforma_liberaciones_portal_proforma_id_fkey"
            columns: ["proforma_id"]
            isOneToOne: false
            referencedRelation: "v_proforma_factura_link"
            referencedColumns: ["proforma_id"]
          },
        ]
      }
      proformas: {
        Row: {
          aceptada_at: string | null
          aceptada_por: string | null
          ajuste_consolidacion_aprobado_at: string | null
          ajuste_consolidacion_aprobado_por: string | null
          bl_master: string | null
          cliente_id: string
          cliente_nombre: string
          conceptos_fiscales: Json | null
          consolidada_en: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          dias_credito: number | null
          embarque_id: string | null
          embarques_ids: string[] | null
          enviada_at: string | null
          enviada_por: string | null
          es_consolidada: boolean
          estado_aprobacion: string
          estado_cliente: string
          estado_proforma: string
          estado_revision: string
          evaluacion_fiscal: Json | null
          expediente: string
          factura_id: string | null
          factura_secundaria_id: string | null
          fecha_emision: string
          fecha_facturacion: string | null
          folio_factura_externa: string | null
          id: string
          iva_mxn: number
          iva_usd: number
          motivo_rechazo: string | null
          notas: string | null
          numero: string
          operador: string | null
          organization_id: string
          origen: string | null
          proformas_origen: string[] | null
          rechazada_at: string | null
          snapshot_emision: Json | null
          subtotal_mxn: number
          subtotal_usd: number
          tasa_iva_aplicada: number
          token_expira_at: string | null
          token_publico: string | null
          total_mxn: number
          total_usd: number
          ultimo_envio_email: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          aceptada_at?: string | null
          aceptada_por?: string | null
          ajuste_consolidacion_aprobado_at?: string | null
          ajuste_consolidacion_aprobado_por?: string | null
          bl_master?: string | null
          cliente_id: string
          cliente_nombre: string
          conceptos_fiscales?: Json | null
          consolidada_en?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          dias_credito?: number | null
          embarque_id?: string | null
          embarques_ids?: string[] | null
          enviada_at?: string | null
          enviada_por?: string | null
          es_consolidada?: boolean
          estado_aprobacion?: string
          estado_cliente?: string
          estado_proforma?: string
          estado_revision?: string
          evaluacion_fiscal?: Json | null
          expediente: string
          factura_id?: string | null
          factura_secundaria_id?: string | null
          fecha_emision?: string
          fecha_facturacion?: string | null
          folio_factura_externa?: string | null
          id?: string
          iva_mxn?: number
          iva_usd?: number
          motivo_rechazo?: string | null
          notas?: string | null
          numero: string
          operador?: string | null
          organization_id?: string
          origen?: string | null
          proformas_origen?: string[] | null
          rechazada_at?: string | null
          snapshot_emision?: Json | null
          subtotal_mxn?: number
          subtotal_usd?: number
          tasa_iva_aplicada?: number
          token_expira_at?: string | null
          token_publico?: string | null
          total_mxn?: number
          total_usd?: number
          ultimo_envio_email?: string | null
          updated_at?: string
        }
        Update: {
          aceptada_at?: string | null
          aceptada_por?: string | null
          ajuste_consolidacion_aprobado_at?: string | null
          ajuste_consolidacion_aprobado_por?: string | null
          bl_master?: string | null
          cliente_id?: string
          cliente_nombre?: string
          conceptos_fiscales?: Json | null
          consolidada_en?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          dias_credito?: number | null
          embarque_id?: string | null
          embarques_ids?: string[] | null
          enviada_at?: string | null
          enviada_por?: string | null
          es_consolidada?: boolean
          estado_aprobacion?: string
          estado_cliente?: string
          estado_proforma?: string
          estado_revision?: string
          evaluacion_fiscal?: Json | null
          expediente?: string
          factura_id?: string | null
          factura_secundaria_id?: string | null
          fecha_emision?: string
          fecha_facturacion?: string | null
          folio_factura_externa?: string | null
          id?: string
          iva_mxn?: number
          iva_usd?: number
          motivo_rechazo?: string | null
          notas?: string | null
          numero?: string
          operador?: string | null
          organization_id?: string
          origen?: string | null
          proformas_origen?: string[] | null
          rechazada_at?: string | null
          snapshot_emision?: Json | null
          subtotal_mxn?: number
          subtotal_usd?: number
          tasa_iva_aplicada?: number
          token_expira_at?: string | null
          token_publico?: string | null
          total_mxn?: number
          total_usd?: number
          ultimo_envio_email?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "proformas_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proformas_consolidada_en_fkey"
            columns: ["consolidada_en"]
            isOneToOne: false
            referencedRelation: "proformas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proformas_consolidada_en_fkey"
            columns: ["consolidada_en"]
            isOneToOne: false
            referencedRelation: "v_proforma_factura_link"
            referencedColumns: ["proforma_id"]
          },
          {
            foreignKeyName: "proformas_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proformas_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proformas_factura_secundaria_id_fkey"
            columns: ["factura_secundaria_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proformas_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      proveedor_alias: {
        Row: {
          alias_normalizado: string
          alias_original: string | null
          created_at: string
          created_by: string | null
          id: string
          organization_id: string
          proveedor_id: string
        }
        ComputedFields: never
        Insert: {
          alias_normalizado: string
          alias_original?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id: string
          proveedor_id: string
        }
        Update: {
          alias_normalizado?: string
          alias_original?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          organization_id?: string
          proveedor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "proveedor_alias_proveedor_id_fkey"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
        ]
      }
      proveedor_contactos: {
        Row: {
          area: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          email: string
          es_principal: boolean
          extension: string
          id: string
          nombre: string
          notas: string | null
          organization_id: string
          proveedor_id: string
          puesto: string
          telefono: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          area?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          email?: string
          es_principal?: boolean
          extension?: string
          id?: string
          nombre: string
          notas?: string | null
          organization_id: string
          proveedor_id: string
          puesto?: string
          telefono?: string
          updated_at?: string
        }
        Update: {
          area?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          email?: string
          es_principal?: boolean
          extension?: string
          id?: string
          nombre?: string
          notas?: string | null
          organization_id?: string
          proveedor_id?: string
          puesto?: string
          telefono?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "proveedor_contactos_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proveedor_contactos_proveedor_id_fkey"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
        ]
      }
      proveedor_documentos: {
        Row: {
          archivo: string
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          fecha_documento: string | null
          fecha_vencimiento: string | null
          id: string
          mime_type: string | null
          nombre: string
          notas: string | null
          organization_id: string
          proveedor_id: string
          tamano_bytes: number | null
          tipo: string
          updated_at: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          archivo: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          fecha_documento?: string | null
          fecha_vencimiento?: string | null
          id?: string
          mime_type?: string | null
          nombre: string
          notas?: string | null
          organization_id: string
          proveedor_id: string
          tamano_bytes?: number | null
          tipo: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Update: {
          archivo?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          fecha_documento?: string | null
          fecha_vencimiento?: string | null
          id?: string
          mime_type?: string | null
          nombre?: string
          notas?: string | null
          organization_id?: string
          proveedor_id?: string
          tamano_bytes?: number | null
          tipo?: string
          updated_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "proveedor_documentos_proveedor_id_fkey"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
        ]
      }
      proveedor_facturas: {
        Row: {
          aprobacion_heredada: boolean
          aprobada_at: string | null
          aprobada_por: string | null
          archivo_pdf_url: string | null
          archivo_xml_url: string | null
          cancelada_por: string | null
          categoria_presupuesto_id: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          dias_credito: number
          embarque_id: string | null
          estado: Database["public"]["Enums"]["estado_proveedor_factura"]
          estado_aprobacion: Database["public"]["Enums"]["estado_aprobacion_factura_proveedor"]
          estado_captura: string
          fecha_cancelacion: string | null
          fecha_emision: string
          fecha_programada_pago: string | null
          fecha_vencimiento: string | null
          folio_interno: string
          folio_proveedor: string
          id: string
          ieps: number
          iva: number
          justificacion_sin_vinculo: string | null
          moneda: Database["public"]["Enums"]["moneda"]
          motivo_cancelacion: string | null
          motivo_rechazo: string | null
          notas: string
          organization_id: string
          origen_carga: string
          proveedor_id: string
          proveedor_nombre: string
          retenciones: number
          rfc_proveedor: string | null
          subtotal: number
          tipo_cambio_usd: number
          total: number
          updated_at: string
          uuid_estatus_sat: string | null
          uuid_fiscal: string | null
          uuid_verificado: boolean | null
          uuid_verificado_fecha: string | null
        }
        ComputedFields: never
        Insert: {
          aprobacion_heredada?: boolean
          aprobada_at?: string | null
          aprobada_por?: string | null
          archivo_pdf_url?: string | null
          archivo_xml_url?: string | null
          cancelada_por?: string | null
          categoria_presupuesto_id: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          dias_credito?: number
          embarque_id?: string | null
          estado?: Database["public"]["Enums"]["estado_proveedor_factura"]
          estado_aprobacion?: Database["public"]["Enums"]["estado_aprobacion_factura_proveedor"]
          estado_captura?: string
          fecha_cancelacion?: string | null
          fecha_emision?: string
          fecha_programada_pago?: string | null
          fecha_vencimiento?: string | null
          folio_interno: string
          folio_proveedor: string
          id?: string
          ieps?: number
          iva?: number
          justificacion_sin_vinculo?: string | null
          moneda?: Database["public"]["Enums"]["moneda"]
          motivo_cancelacion?: string | null
          motivo_rechazo?: string | null
          notas?: string
          organization_id?: string
          origen_carga?: string
          proveedor_id: string
          proveedor_nombre?: string
          retenciones?: number
          rfc_proveedor?: string | null
          subtotal?: number
          tipo_cambio_usd?: number
          total?: number
          updated_at?: string
          uuid_estatus_sat?: string | null
          uuid_fiscal?: string | null
          uuid_verificado?: boolean | null
          uuid_verificado_fecha?: string | null
        }
        Update: {
          aprobacion_heredada?: boolean
          aprobada_at?: string | null
          aprobada_por?: string | null
          archivo_pdf_url?: string | null
          archivo_xml_url?: string | null
          cancelada_por?: string | null
          categoria_presupuesto_id?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          dias_credito?: number
          embarque_id?: string | null
          estado?: Database["public"]["Enums"]["estado_proveedor_factura"]
          estado_aprobacion?: Database["public"]["Enums"]["estado_aprobacion_factura_proveedor"]
          estado_captura?: string
          fecha_cancelacion?: string | null
          fecha_emision?: string
          fecha_programada_pago?: string | null
          fecha_vencimiento?: string | null
          folio_interno?: string
          folio_proveedor?: string
          id?: string
          ieps?: number
          iva?: number
          justificacion_sin_vinculo?: string | null
          moneda?: Database["public"]["Enums"]["moneda"]
          motivo_cancelacion?: string | null
          motivo_rechazo?: string | null
          notas?: string
          organization_id?: string
          origen_carga?: string
          proveedor_id?: string
          proveedor_nombre?: string
          retenciones?: number
          rfc_proveedor?: string | null
          subtotal?: number
          tipo_cambio_usd?: number
          total?: number
          updated_at?: string
          uuid_estatus_sat?: string | null
          uuid_fiscal?: string | null
          uuid_verificado?: boolean | null
          uuid_verificado_fecha?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pf_shipment_same_org_fk"
            columns: ["embarque_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "proveedor_facturas_categoria_presupuesto_id_fkey"
            columns: ["categoria_presupuesto_id"]
            isOneToOne: false
            referencedRelation: "presupuesto_categorias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proveedor_facturas_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proveedor_facturas_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proveedor_facturas_proveedor_id_fkey"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
        ]
      }
      proveedor_facturas_conceptos: {
        Row: {
          cantidad: number
          clave_unidad: string | null
          concepto_costo_id: string | null
          created_at: string
          descripcion: string
          id: string
          ieps: number
          iva: number
          monto: number
          organization_id: string
          proveedor_factura_id: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          cantidad?: number
          clave_unidad?: string | null
          concepto_costo_id?: string | null
          created_at?: string
          descripcion?: string
          id?: string
          ieps?: number
          iva?: number
          monto?: number
          organization_id?: string
          proveedor_factura_id: string
          updated_at?: string | null
        }
        Update: {
          cantidad?: number
          clave_unidad?: string | null
          concepto_costo_id?: string | null
          created_at?: string
          descripcion?: string
          id?: string
          ieps?: number
          iva?: number
          monto?: number
          organization_id?: string
          proveedor_factura_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pfc_cc_same_org_fk"
            columns: ["concepto_costo_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "conceptos_costo"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "pfc_pf_same_org_fk"
            columns: ["proveedor_factura_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "cxp_alertas_vencimiento"
            referencedColumns: ["proveedor_factura_id", "organization_id"]
          },
          {
            foreignKeyName: "pfc_pf_same_org_fk"
            columns: ["proveedor_factura_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "proveedor_facturas"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "pfc_pf_same_org_fk"
            columns: ["proveedor_factura_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "v_proveedor_facturas_saldo"
            referencedColumns: ["proveedor_factura_id", "organization_id"]
          },
          {
            foreignKeyName: "proveedor_facturas_conceptos_concepto_costo_id_fkey"
            columns: ["concepto_costo_id"]
            isOneToOne: false
            referencedRelation: "conceptos_costo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proveedor_facturas_conceptos_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proveedor_facturas_conceptos_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "cxp_alertas_vencimiento"
            referencedColumns: ["proveedor_factura_id"]
          },
          {
            foreignKeyName: "proveedor_facturas_conceptos_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "proveedor_facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proveedor_facturas_conceptos_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "v_proveedor_facturas_saldo"
            referencedColumns: ["proveedor_factura_id"]
          },
        ]
      }
      proveedor_notas_credito: {
        Row: {
          aprobada_at: string | null
          aprobada_por: string | null
          archivo_pdf_url: string | null
          archivo_xml_url: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          descripcion: string
          estado: Database["public"]["Enums"]["estado_nota_credito_proveedor"]
          fecha: string
          folio_nc: string
          id: string
          moneda: Database["public"]["Enums"]["moneda"]
          monto: number
          motivo: Database["public"]["Enums"]["motivo_nota_credito_proveedor"]
          organization_id: string
          proveedor_factura_id: string
          subtotal: number | null
          tipo_cambio: number | null
          tipo_cambio_mxn: number | null
          updated_at: string
          uuid_estatus_sat: string | null
          uuid_fiscal: string | null
          uuid_verificado_fecha: string | null
        }
        ComputedFields: never
        Insert: {
          aprobada_at?: string | null
          aprobada_por?: string | null
          archivo_pdf_url?: string | null
          archivo_xml_url?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          descripcion?: string
          estado?: Database["public"]["Enums"]["estado_nota_credito_proveedor"]
          fecha?: string
          folio_nc?: string
          id?: string
          moneda?: Database["public"]["Enums"]["moneda"]
          monto?: number
          motivo?: Database["public"]["Enums"]["motivo_nota_credito_proveedor"]
          organization_id?: string
          proveedor_factura_id: string
          subtotal?: number | null
          tipo_cambio?: number | null
          tipo_cambio_mxn?: number | null
          updated_at?: string
          uuid_estatus_sat?: string | null
          uuid_fiscal?: string | null
          uuid_verificado_fecha?: string | null
        }
        Update: {
          aprobada_at?: string | null
          aprobada_por?: string | null
          archivo_pdf_url?: string | null
          archivo_xml_url?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          descripcion?: string
          estado?: Database["public"]["Enums"]["estado_nota_credito_proveedor"]
          fecha?: string
          folio_nc?: string
          id?: string
          moneda?: Database["public"]["Enums"]["moneda"]
          monto?: number
          motivo?: Database["public"]["Enums"]["motivo_nota_credito_proveedor"]
          organization_id?: string
          proveedor_factura_id?: string
          subtotal?: number | null
          tipo_cambio?: number | null
          tipo_cambio_mxn?: number | null
          updated_at?: string
          uuid_estatus_sat?: string | null
          uuid_fiscal?: string | null
          uuid_verificado_fecha?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "proveedor_notas_credito_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "cxp_alertas_vencimiento"
            referencedColumns: ["proveedor_factura_id"]
          },
          {
            foreignKeyName: "proveedor_notas_credito_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "proveedor_facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proveedor_notas_credito_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "v_proveedor_facturas_saldo"
            referencedColumns: ["proveedor_factura_id"]
          },
        ]
      }
      proveedores: {
        Row: {
          aba_routing: string | null
          aprobado_at: string | null
          aprobado_por: string | null
          banco: string | null
          banco_direccion: string | null
          banco_intermediario: string | null
          banco_intermediario_swift: string | null
          banco_pais: string | null
          beneficiario: string | null
          categoria: Database["public"]["Enums"]["categoria_proveedor"] | null
          ciudad: string | null
          clabe: string | null
          contacto: string
          cp: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          dias_credito: number
          direccion: string | null
          email: string
          estado: string | null
          estado_alta: string
          iban: string | null
          id: string
          moneda_preferida: Database["public"]["Enums"]["moneda"]
          nombre: string
          organization_id: string
          origen_proveedor:
            | Database["public"]["Enums"]["origen_proveedor"]
            | null
          pais: string | null
          referencia_pago: string | null
          regimen_fiscal: string | null
          rfc: string
          subtipo_gasto:
            | Database["public"]["Enums"]["subtipo_gasto_operativo"]
            | null
          swift_bic: string | null
          telefono: string
          tipo: Database["public"]["Enums"]["tipo_proveedor"] | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          aba_routing?: string | null
          aprobado_at?: string | null
          aprobado_por?: string | null
          banco?: string | null
          banco_direccion?: string | null
          banco_intermediario?: string | null
          banco_intermediario_swift?: string | null
          banco_pais?: string | null
          beneficiario?: string | null
          categoria?: Database["public"]["Enums"]["categoria_proveedor"] | null
          ciudad?: string | null
          clabe?: string | null
          contacto?: string
          cp?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          dias_credito?: number
          direccion?: string | null
          email?: string
          estado?: string | null
          estado_alta?: string
          iban?: string | null
          id?: string
          moneda_preferida?: Database["public"]["Enums"]["moneda"]
          nombre: string
          organization_id?: string
          origen_proveedor?:
            | Database["public"]["Enums"]["origen_proveedor"]
            | null
          pais?: string | null
          referencia_pago?: string | null
          regimen_fiscal?: string | null
          rfc?: string
          subtipo_gasto?:
            | Database["public"]["Enums"]["subtipo_gasto_operativo"]
            | null
          swift_bic?: string | null
          telefono?: string
          tipo?: Database["public"]["Enums"]["tipo_proveedor"] | null
          updated_at?: string
        }
        Update: {
          aba_routing?: string | null
          aprobado_at?: string | null
          aprobado_por?: string | null
          banco?: string | null
          banco_direccion?: string | null
          banco_intermediario?: string | null
          banco_intermediario_swift?: string | null
          banco_pais?: string | null
          beneficiario?: string | null
          categoria?: Database["public"]["Enums"]["categoria_proveedor"] | null
          ciudad?: string | null
          clabe?: string | null
          contacto?: string
          cp?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          dias_credito?: number
          direccion?: string | null
          email?: string
          estado?: string | null
          estado_alta?: string
          iban?: string | null
          id?: string
          moneda_preferida?: Database["public"]["Enums"]["moneda"]
          nombre?: string
          organization_id?: string
          origen_proveedor?:
            | Database["public"]["Enums"]["origen_proveedor"]
            | null
          pais?: string | null
          referencia_pago?: string | null
          regimen_fiscal?: string | null
          rfc?: string
          subtipo_gasto?:
            | Database["public"]["Enums"]["subtipo_gasto_operativo"]
            | null
          swift_bic?: string | null
          telefono?: string
          tipo?: Database["public"]["Enums"]["tipo_proveedor"] | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "proveedores_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      provisioning_log: {
        Row: {
          accion: string
          created_at: string
          created_by: string | null
          detalles: NonNullable<Json>
          entidad: string
          filas_afectadas: number
          id: string
          organization_id: string
          source: string
        }
        ComputedFields: never
        Insert: {
          accion: string
          created_at?: string
          created_by?: string | null
          detalles?: NonNullable<Json>
          entidad: string
          filas_afectadas?: number
          id?: string
          organization_id: string
          source: string
        }
        Update: {
          accion?: string
          created_at?: string
          created_by?: string | null
          detalles?: NonNullable<Json>
          entidad?: string
          filas_afectadas?: number
          id?: string
          organization_id?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "provisioning_log_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      puertos: {
        Row: {
          activo: boolean
          code: string
          country: string
          created_at: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          code: string
          country: string
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          activo?: boolean
          code?: string
          country?: string
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      ratelimit_buckets: {
        Row: {
          bucket_key: string
          count: number
          updated_at: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          bucket_key: string
          count?: number
          updated_at?: string
          window_start?: string
        }
        Update: {
          bucket_key?: string
          count?: number
          updated_at?: string
          window_start?: string
        }
        Relationships: []
      }
      refacturaciones: {
        Row: {
          cerrado_at: string | null
          cliente_destino_id: string
          cliente_origen_id: string | null
          created_at: string
          created_by: string | null
          embarque_id: string | null
          estado: string
          factura_nueva_id: string | null
          factura_original_id: string
          id: string
          motivo: string
          organization_id: string
          pago_nuevo_id: string | null
          pago_original_id: string | null
          paso_actual: number
          ruta_fiscal: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cerrado_at?: string | null
          cliente_destino_id: string
          cliente_origen_id?: string | null
          created_at?: string
          created_by?: string | null
          embarque_id?: string | null
          estado?: string
          factura_nueva_id?: string | null
          factura_original_id: string
          id?: string
          motivo?: string
          organization_id: string
          pago_nuevo_id?: string | null
          pago_original_id?: string | null
          paso_actual?: number
          ruta_fiscal?: string
          updated_at?: string
        }
        Update: {
          cerrado_at?: string | null
          cliente_destino_id?: string
          cliente_origen_id?: string | null
          created_at?: string
          created_by?: string | null
          embarque_id?: string | null
          estado?: string
          factura_nueva_id?: string | null
          factura_original_id?: string
          id?: string
          motivo?: string
          organization_id?: string
          pago_nuevo_id?: string | null
          pago_original_id?: string | null
          paso_actual?: number
          ruta_fiscal?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "refacturaciones_factura_nueva_id_fkey"
            columns: ["factura_nueva_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refacturaciones_factura_original_id_fkey"
            columns: ["factura_original_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
        ]
      }
      rep_agrupado_documentos: {
        Row: {
          aplicado: number
          contenido: string
          credito: number
          factura_id: string | null
          folio: string | null
          importe: number
          movimiento: string
          organization_id: string
          relacionado: string | null
          saldo: number | null
          tipo: string
          uuid_cfdi: string
        }
        ComputedFields: never
        Insert: {
          aplicado?: number
          contenido: string
          credito?: number
          factura_id?: string | null
          folio?: string | null
          importe: number
          movimiento: string
          organization_id: string
          relacionado?: string | null
          saldo?: never
          tipo: string
          uuid_cfdi: string
        }
        Update: {
          aplicado?: number
          contenido?: string
          credito?: number
          factura_id?: string | null
          folio?: string | null
          importe?: number
          movimiento?: string
          organization_id?: string
          relacionado?: string | null
          saldo?: never
          tipo?: string
          uuid_cfdi?: string
        }
        Relationships: [
          {
            foreignKeyName: "rep_agrupado_documentos_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: true
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rep_agrupado_documentos_organization_id_movimiento_fkey"
            columns: ["organization_id", "movimiento"]
            isOneToOne: false
            referencedRelation: "rep_agrupados"
            referencedColumns: ["organization_id", "movimiento"]
          },
          {
            foreignKeyName: "rep_agrupado_documentos_relacionado_fkey"
            columns: ["relacionado"]
            isOneToOne: false
            referencedRelation: "rep_agrupado_documentos"
            referencedColumns: ["uuid_cfdi"]
          },
        ]
      }
      rep_agrupados: {
        Row: {
          acceso: string | null
          actor: string
          cliente: string
          creado: string
          cuenta: string
          fecha: string
          folio: string | null
          huella_xml: string
          importe: number
          movimiento: string
          organization_id: string
          proveedor: string | null
          rep: string | null
          resumen: NonNullable<Json>
          revision: string
          verificado: string | null
          version: string
        }
        ComputedFields: never
        Insert: {
          acceso?: string | null
          actor: string
          cliente: string
          creado?: string
          cuenta: string
          fecha: string
          folio?: string | null
          huella_xml: string
          importe: number
          movimiento: string
          organization_id: string
          proveedor?: string | null
          rep?: string | null
          resumen: NonNullable<Json>
          revision: string
          verificado?: string | null
          version: string
        }
        Update: {
          acceso?: string | null
          actor?: string
          cliente?: string
          creado?: string
          cuenta?: string
          fecha?: string
          folio?: string | null
          huella_xml?: string
          importe?: number
          movimiento?: string
          organization_id?: string
          proveedor?: string | null
          rep?: string | null
          resumen?: NonNullable<Json>
          revision?: string
          verificado?: string | null
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "rep_agrupados_acceso_fkey"
            columns: ["acceso"]
            isOneToOne: false
            referencedRelation: "mcp_accesos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rep_agrupados_cliente_fkey"
            columns: ["cliente"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rep_agrupados_cuenta_fkey"
            columns: ["cuenta"]
            isOneToOne: false
            referencedRelation: "cuentas_bancarias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rep_agrupados_movimiento_fkey"
            columns: ["movimiento"]
            isOneToOne: true
            referencedRelation: "bbva_movimientos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rep_agrupados_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      role_change_log: {
        Row: {
          changed_by: string | null
          created_at: string
          from_role: string | null
          id: string
          motivo: string | null
          organization_id: string | null
          source: string
          to_role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          changed_by?: string | null
          created_at?: string
          from_role?: string | null
          id?: string
          motivo?: string | null
          organization_id?: string | null
          source: string
          to_role: string
          user_id: string
        }
        Update: {
          changed_by?: string | null
          created_at?: string
          from_role?: string | null
          id?: string
          motivo?: string | null
          organization_id?: string | null
          source?: string
          to_role?: string
          user_id?: string
        }
        Relationships: []
      }
      seguros_embarque: {
        Row: {
          aseguradora: string
          certificado_url: string | null
          cobertura_descripcion: string | null
          contacto: string | null
          created_at: string
          created_by: string | null
          deducible: number
          deleted_at: string | null
          embarque_id: string
          id: string
          moneda: string
          notas: string | null
          numero_poliza: string
          organization_id: string
          prima: number
          proveedor_factura_id: string | null
          suma_asegurada: number
          updated_at: string
          updated_by: string | null
          vigencia_desde: string
          vigencia_hasta: string
        }
        ComputedFields: never
        Insert: {
          aseguradora: string
          certificado_url?: string | null
          cobertura_descripcion?: string | null
          contacto?: string | null
          created_at?: string
          created_by?: string | null
          deducible?: number
          deleted_at?: string | null
          embarque_id: string
          id?: string
          moneda?: string
          notas?: string | null
          numero_poliza: string
          organization_id: string
          prima?: number
          proveedor_factura_id?: string | null
          suma_asegurada?: number
          updated_at?: string
          updated_by?: string | null
          vigencia_desde: string
          vigencia_hasta: string
        }
        Update: {
          aseguradora?: string
          certificado_url?: string | null
          cobertura_descripcion?: string | null
          contacto?: string | null
          created_at?: string
          created_by?: string | null
          deducible?: number
          deleted_at?: string | null
          embarque_id?: string
          id?: string
          moneda?: string
          notas?: string | null
          numero_poliza?: string
          organization_id?: string
          prima?: number
          proveedor_factura_id?: string | null
          suma_asegurada?: number
          updated_at?: string
          updated_by?: string | null
          vigencia_desde?: string
          vigencia_hasta?: string
        }
        Relationships: [
          {
            foreignKeyName: "insurance_pf_same_org_fk"
            columns: ["proveedor_factura_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "cxp_alertas_vencimiento"
            referencedColumns: ["proveedor_factura_id", "organization_id"]
          },
          {
            foreignKeyName: "insurance_pf_same_org_fk"
            columns: ["proveedor_factura_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "proveedor_facturas"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "insurance_pf_same_org_fk"
            columns: ["proveedor_factura_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "v_proveedor_facturas_saldo"
            referencedColumns: ["proveedor_factura_id", "organization_id"]
          },
          {
            foreignKeyName: "insurance_shipment_same_org_fk"
            columns: ["embarque_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "seguros_embarque_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seguros_embarque_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "cxp_alertas_vencimiento"
            referencedColumns: ["proveedor_factura_id"]
          },
          {
            foreignKeyName: "seguros_embarque_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "proveedor_facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seguros_embarque_proveedor_factura_id_fkey"
            columns: ["proveedor_factura_id"]
            isOneToOne: false
            referencedRelation: "v_proveedor_facturas_saldo"
            referencedColumns: ["proveedor_factura_id"]
          },
        ]
      }
      super_admin_org_activa: {
        Row: {
          created_at: string
          organization_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          organization_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          organization_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "super_admin_org_activa_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      suppressed_emails: {
        Row: {
          created_at: string
          email: string
          id: string
          metadata: Json | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          metadata?: Json | null
          reason: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          metadata?: Json | null
          reason?: string
        }
        Relationships: []
      }
      sustituciones_rep: {
        Row: {
          actor: string
          acuse: string | null
          cancela: string | null
          cancelacion_via_mcp: boolean
          cerrado: string | null
          creado: string
          fase: string
          fiscal: Json | null
          folio: number | null
          folio_original: string | null
          id: string
          organization_id: string
          original: string
          pago_id: string
          propuesta_mcp: string | null
          proveedor_nuevo: string | null
          proveedor_original: string
          respaldo_nuevo: string | null
          respaldo_original: string
          revision: string
          serie: string | null
          solicitado: string | null
          sustituto: string | null
          timbrado: string | null
          timbrado_via_mcp: boolean
          version_pago: string
        }
        ComputedFields: never
        Insert: {
          actor: string
          acuse?: string | null
          cancela?: string | null
          cancelacion_via_mcp?: boolean
          cerrado?: string | null
          creado?: string
          fase?: string
          fiscal?: Json | null
          folio?: number | null
          folio_original?: string | null
          id?: string
          organization_id: string
          original: string
          pago_id: string
          propuesta_mcp?: string | null
          proveedor_nuevo?: string | null
          proveedor_original: string
          respaldo_nuevo?: string | null
          respaldo_original: string
          revision: string
          serie?: string | null
          solicitado?: string | null
          sustituto?: string | null
          timbrado?: string | null
          timbrado_via_mcp?: boolean
          version_pago: string
        }
        Update: {
          actor?: string
          acuse?: string | null
          cancela?: string | null
          cancelacion_via_mcp?: boolean
          cerrado?: string | null
          creado?: string
          fase?: string
          fiscal?: Json | null
          folio?: number | null
          folio_original?: string | null
          id?: string
          organization_id?: string
          original?: string
          pago_id?: string
          propuesta_mcp?: string | null
          proveedor_nuevo?: string | null
          proveedor_original?: string
          respaldo_nuevo?: string | null
          respaldo_original?: string
          revision?: string
          serie?: string | null
          solicitado?: string | null
          sustituto?: string | null
          timbrado?: string | null
          timbrado_via_mcp?: boolean
          version_pago?: string
        }
        Relationships: [
          {
            foreignKeyName: "sustituciones_rep_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "pagos_factura"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sustituciones_rep_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "v_pagos_rep_pendientes"
            referencedColumns: ["pago_id"]
          },
          {
            foreignKeyName: "sustituciones_rep_pago_id_fkey"
            columns: ["pago_id"]
            isOneToOne: false
            referencedRelation: "v_reps_historico"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sustituciones_rep_propuesta_mcp_fkey"
            columns: ["propuesta_mcp"]
            isOneToOne: true
            referencedRelation: "mcp_propuestas_rep"
            referencedColumns: ["id"]
          },
        ]
      }
      tipos_cambio_dof: {
        Row: {
          created_at: string
          eur_mxn: number | null
          fecha: string
          fecha_publicacion_usd: string | null
          fuente: string
          origen: string
          updated_at: string
          usd_mxn: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          eur_mxn?: number | null
          fecha: string
          fecha_publicacion_usd?: string | null
          fuente?: string
          origen?: string
          updated_at?: string
          usd_mxn: number
        }
        Update: {
          created_at?: string
          eur_mxn?: number | null
          fecha?: string
          fecha_publicacion_usd?: string | null
          fuente?: string
          origen?: string
          updated_at?: string
          usd_mxn?: number
        }
        Relationships: []
      }
      tipos_contenedor: {
        Row: {
          activo: boolean
          code: string
          created_at: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          activo?: boolean
          code: string
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          activo?: boolean
          code?: string
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      tracking_externo: {
        Row: {
          created_at: string
          embarque_id: string
          failed_reason: string | null
          id: string
          last_event_at: string | null
          last_synced_at: string | null
          organization_id: string
          provider: string
          raw_payload: Json | null
          request_number: string
          request_type: string
          scac: string
          shipment_id: string | null
          status: string
          tracking_request_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          embarque_id: string
          failed_reason?: string | null
          id?: string
          last_event_at?: string | null
          last_synced_at?: string | null
          organization_id?: string
          provider?: string
          raw_payload?: Json | null
          request_number: string
          request_type: string
          scac: string
          shipment_id?: string | null
          status?: string
          tracking_request_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          embarque_id?: string
          failed_reason?: string | null
          id?: string
          last_event_at?: string | null
          last_synced_at?: string | null
          organization_id?: string
          provider?: string
          raw_payload?: Json | null
          request_number?: string
          request_type?: string
          scac?: string
          shipment_id?: string | null
          status?: string
          tracking_request_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tracking_externo_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
        ]
      }
      tracking_intentos: {
        Row: {
          accion: string
          created_at: string
          detalle: Json | null
          embarque_id: string
          http_status: number | null
          id: string
          mensaje: string | null
          organization_id: string
          provider: string
          request_number: string | null
          request_type: string | null
          resultado: string
          scac: string | null
          tracking_request_id: string | null
          usuario_email: string | null
          usuario_id: string | null
        }
        ComputedFields: never
        Insert: {
          accion?: string
          created_at?: string
          detalle?: Json | null
          embarque_id: string
          http_status?: number | null
          id?: string
          mensaje?: string | null
          organization_id: string
          provider?: string
          request_number?: string | null
          request_type?: string | null
          resultado: string
          scac?: string | null
          tracking_request_id?: string | null
          usuario_email?: string | null
          usuario_id?: string | null
        }
        Update: {
          accion?: string
          created_at?: string
          detalle?: Json | null
          embarque_id?: string
          http_status?: number | null
          id?: string
          mensaje?: string | null
          organization_id?: string
          provider?: string
          request_number?: string | null
          request_type?: string | null
          resultado?: string
          scac?: string | null
          tracking_request_id?: string | null
          usuario_email?: string | null
          usuario_id?: string | null
        }
        Relationships: []
      }
      tracking_links: {
        Row: {
          created_at: string | null
          created_by: string
          embarque_id: string
          expires_at: string
          id: string
          organization_id: string
          token: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          created_by?: string
          embarque_id: string
          expires_at?: string
          id?: string
          organization_id?: string
          token?: string
        }
        Update: {
          created_at?: string | null
          created_by?: string
          embarque_id?: string
          expires_at?: string
          id?: string
          organization_id?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "tracking_links_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
        ]
      }
      tracking_webhook_log: {
        Row: {
          error: string | null
          event_id: string | null
          event_type: string
          id: string
          payload: NonNullable<Json>
          processed: boolean
          processed_at: string | null
          provider: string
          received_at: string
          shipment_id: string | null
          tracking_request_id: string | null
        }
        ComputedFields: never
        Insert: {
          error?: string | null
          event_id?: string | null
          event_type: string
          id?: string
          payload: NonNullable<Json>
          processed?: boolean
          processed_at?: string | null
          provider?: string
          received_at?: string
          shipment_id?: string | null
          tracking_request_id?: string | null
        }
        Update: {
          error?: string | null
          event_id?: string | null
          event_type?: string
          id?: string
          payload?: NonNullable<Json>
          processed?: boolean
          processed_at?: string | null
          provider?: string
          received_at?: string
          shipment_id?: string | null
          tracking_request_id?: string | null
        }
        Relationships: []
      }
      traspasos_bancarios: {
        Row: {
          client_request_id: string | null
          comision: number
          concepto: string
          created_at: string
          created_by: string | null
          cuenta_destino_id: string
          cuenta_origen_id: string
          deleted_at: string | null
          estado: string
          fecha: string
          folio: string
          id: string
          moneda_destino: Database["public"]["Enums"]["moneda"]
          moneda_origen: Database["public"]["Enums"]["moneda"]
          monto_destino: number
          monto_origen: number
          motivo_cancelacion: string
          organization_id: string
          referencia: string
          tipo_cambio: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          client_request_id?: string | null
          comision?: number
          concepto?: string
          created_at?: string
          created_by?: string | null
          cuenta_destino_id: string
          cuenta_origen_id: string
          deleted_at?: string | null
          estado?: string
          fecha: string
          folio: string
          id?: string
          moneda_destino: Database["public"]["Enums"]["moneda"]
          moneda_origen: Database["public"]["Enums"]["moneda"]
          monto_destino: number
          monto_origen: number
          motivo_cancelacion?: string
          organization_id?: string
          referencia?: string
          tipo_cambio?: number
          updated_at?: string
        }
        Update: {
          client_request_id?: string | null
          comision?: number
          concepto?: string
          created_at?: string
          created_by?: string | null
          cuenta_destino_id?: string
          cuenta_origen_id?: string
          deleted_at?: string | null
          estado?: string
          fecha?: string
          folio?: string
          id?: string
          moneda_destino?: Database["public"]["Enums"]["moneda"]
          moneda_origen?: Database["public"]["Enums"]["moneda"]
          monto_destino?: number
          monto_origen?: number
          motivo_cancelacion?: string
          organization_id?: string
          referencia?: string
          tipo_cambio?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "traspasos_bancarios_cuenta_destino_id_fkey"
            columns: ["cuenta_destino_id"]
            isOneToOne: false
            referencedRelation: "cuentas_bancarias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "traspasos_bancarios_cuenta_origen_id_fkey"
            columns: ["cuenta_origen_id"]
            isOneToOne: false
            referencedRelation: "cuentas_bancarias"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      vendedora_config: {
        Row: {
          activa: boolean
          created_at: string
          fecha_alta: string
          id: string
          organization_id: string
          porcentaje_default: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          activa?: boolean
          created_at?: string
          fecha_alta?: string
          id?: string
          organization_id: string
          porcentaje_default?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          activa?: boolean
          created_at?: string
          fecha_alta?: string
          id?: string
          organization_id?: string
          porcentaje_default?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      costeo_tarifas_vigentes_v: {
        Row: {
          agente_id: string | null
          agente_nombre: string | null
          agente_proveedor_id: string | null
          agente_proveedor_nombre: string | null
          dias_credito: number | null
          dias_libres_almacenaje_lcl: number | null
          dias_libres_demoras: number | null
          estado: string | null
          flete_base: number | null
          frecuencia_resuelta: string | null
          id: string | null
          moneda: string | null
          naviera_carta_garantia_activa: boolean | null
          naviera_carta_garantia_vigente_hasta: string | null
          naviera_condicion_id: string | null
          naviera_demora_desde_dia: number | null
          naviera_demora_dia_6: number | null
          naviera_demora_hasta_dia: number | null
          naviera_demora_moneda: string | null
          naviera_dias_libres_default: number | null
          naviera_frecuencia: string | null
          naviera_id: string | null
          naviera_nombre: string | null
          naviera_tiene_carta_garantia: boolean | null
          organization_id: string | null
          puerto_destino_code: string | null
          puerto_destino_country: string | null
          puerto_destino_id: string | null
          puerto_destino_nombre: string | null
          puerto_origen_code: string | null
          puerto_origen_country: string | null
          puerto_origen_id: string | null
          puerto_origen_nombre: string | null
          recargos_total: number | null
          ruta_id: string | null
          tarifa_frecuencia_override: string | null
          tipo_contenedor_id: string | null
          tipo_contenedor_nombre: string | null
          total_comparable: number | null
          transit_time_dias: number | null
          vigente_desde: string | null
          vigente_hasta: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "costeo_agentes_proveedor_id_fkey"
            columns: ["agente_proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_rutas_puerto_destino_id_fkey"
            columns: ["puerto_destino_id"]
            isOneToOne: false
            referencedRelation: "puertos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_rutas_puerto_origen_id_fkey"
            columns: ["puerto_origen_id"]
            isOneToOne: false
            referencedRelation: "puertos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_tarifas_agente_id_fkey"
            columns: ["agente_id"]
            isOneToOne: false
            referencedRelation: "costeo_agentes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_tarifas_naviera_id_fkey"
            columns: ["naviera_id"]
            isOneToOne: false
            referencedRelation: "navieras"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_tarifas_ruta_id_fkey"
            columns: ["ruta_id"]
            isOneToOne: false
            referencedRelation: "costeo_rutas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "costeo_tarifas_tipo_contenedor_id_fkey"
            columns: ["tipo_contenedor_id"]
            isOneToOne: false
            referencedRelation: "tipos_contenedor"
            referencedColumns: ["id"]
          },
        ]
      }
      cxp_alertas_vencimiento: {
        Row: {
          dias_a_vencer: number | null
          estado: string | null
          fecha_vencimiento: string | null
          folio_interno: string | null
          folio_proveedor: string | null
          moneda: Database["public"]["Enums"]["moneda"] | null
          organization_id: string | null
          proveedor_factura_id: string | null
          proveedor_id: string | null
          proveedor_nombre: string | null
          saldo: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "proveedor_facturas_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proveedor_facturas_proveedor_id_fkey"
            columns: ["proveedor_id"]
            isOneToOne: false
            referencedRelation: "proveedores"
            referencedColumns: ["id"]
          },
        ]
      }
      embarques_interno_v: {
        Row: {
          cerrado_snapshot: Json | null
          created_by_email: string | null
          id: string | null
          organization_id: string | null
          reabierto_motivo: string | null
          tarifa_delta_jsonb: Json | null
        }
        ComputedFields: never
        Relationships: []
      }
      lp_commission_origins: {
        Row: {
          amount: number | null
          beneficiary: string | null
          broker: boolean | null
          invoice: string | null
          live: boolean | null
          org: string | null
          payment: string | null
          settlement: string | null
          shipment: string | null
          source: string | null
          state: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      lp_financial_sources: {
        Row: {
          amount: number | null
          currency: string | null
          day: string | null
          details: Json | null
          doc_rate: number | null
          id: string | null
          kind: string | null
          organization_id: string | null
          reference: string | null
          state: string | null
          variant: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      lp_financial_sources_before_dates: {
        Row: {
          amount: number | null
          currency: string | null
          day: string | null
          details: Json | null
          doc_rate: number | null
          id: string | null
          kind: string | null
          organization_id: string | null
          reference: string | null
          state: string | null
          variant: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      lp_paid_commissions: {
        Row: {
          amount: number | null
          day: string | null
          org: string | null
          ref: string | null
          source: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_pagos_rep_pendientes: {
        Row: {
          cliente_id: string | null
          dias_restantes: number | null
          embarque_id: string | null
          factura_id: string | null
          factura_numero: string | null
          factura_serie: string | null
          factura_uuid: string | null
          fecha_limite_rep: string | null
          fecha_pago: string | null
          moneda: Database["public"]["Enums"]["moneda"] | null
          monto_aplicado_factura: number | null
          organization_id: string | null
          pago_id: string | null
          tipo_cambio: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "facturas_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "facturas_embarque_id_fkey"
            columns: ["embarque_id"]
            isOneToOne: false
            referencedRelation: "embarques"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagos_factura_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagos_factura_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      v_proforma_factura_link: {
        Row: {
          cliente_id: string | null
          es_consolidada: boolean | null
          estado_proforma: string | null
          estado_revision: string | null
          factura_estado: Database["public"]["Enums"]["estado_factura"] | null
          factura_id: string | null
          factura_numero: string | null
          organization_id: string | null
          proforma_id: string | null
          proforma_numero: string | null
          proformas_origen: string[] | null
          timbrado_en: string | null
          uuid_fiscal: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "proformas_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proformas_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proformas_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      v_proveedor_facturas_saldo: {
        Row: {
          notas_credito_aplicadas: number | null
          organization_id: string | null
          pagado: number | null
          proveedor_factura_id: string | null
          saldo: number | null
          total: number | null
        }
        ComputedFields: never
        Insert: {
          notas_credito_aplicadas?: never
          organization_id?: string | null
          pagado?: never
          proveedor_factura_id?: string | null
          saldo?: never
          total?: number | null
        }
        Update: {
          notas_credito_aplicadas?: never
          organization_id?: string | null
          pagado?: never
          proveedor_factura_id?: string | null
          saldo?: never
          total?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "proveedor_facturas_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      v_reps_historico: {
        Row: {
          busqueda: string | null
          cliente_nombre: string | null
          estado_visible: string | null
          factura_id: string | null
          factura_numero: string | null
          fecha_pago: string | null
          folio_rep: string | null
          id: string | null
          moneda: Database["public"]["Enums"]["moneda"] | null
          monto: number | null
          organization_id: string | null
          rep_cancellation_status: string | null
          timbrado_rep_en: string | null
          uuid_rep: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "pagos_factura_factura_id_fkey"
            columns: ["factura_id"]
            isOneToOne: false
            referencedRelation: "facturas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagos_factura_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      v_saldos_cuentas_bancarias: {
        Row: {
          cuenta_bancaria_id: string | null
          total_abonos: number | null
          total_cargos: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "bbva_movimientos_cuenta_bancaria_id_fkey"
            columns: ["cuenta_bancaria_id"]
            isOneToOne: false
            referencedRelation: "cuentas_bancarias"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      _ag06_captura: { Args: { datos: Json; empresa: string }; Returns: Json }
      _ag06_consulta: { Args: { args: Json; empresa: string }; Returns: Json }
      _ag06_documentos: {
        Args: {
          empresa: string
          mov: Omit<
            Database["public"]["Tables"]["bbva_movimientos"]["Row"],
            Database["public"]["Tables"]["bbva_movimientos"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _ag06_factura: {
        Args: { empresa: string; factura: string }
        Returns: Json
      }
      _ag06_pago_resumen: {
        Args: { p_datos: Json; p_org: string }
        Returns: Json
      }
      _ag06_reasignacion: {
        Args: {
          p_costo?: string
          p_destino: string
          p_factura: string
          p_org: string
        }
        Returns: Json
      }
      _ag06_remesa: { Args: { args: Json; empresa: string }; Returns: Json }
      _ag09_aplicar_nc: {
        Args: {
          d: Omit<
            Database["public"]["Tables"]["cxc_cfdi_externo"]["Row"],
            Database["public"]["Tables"]["cxc_cfdi_externo"]["ComputedFields"]
          >
          f: Omit<
            Database["public"]["Tables"]["facturas"]["Row"],
            Database["public"]["Tables"]["facturas"]["ComputedFields"]
          >
          ingreso: Omit<
            Database["public"]["Tables"]["cxc_cfdi_externo"]["Row"],
            Database["public"]["Tables"]["cxc_cfdi_externo"]["ComputedFields"]
          >
          linea: number
          soporte: string
        }
        Returns: string
      }
      _ag09_apunte: {
        Args: {
          aplicado: number
          m: Omit<
            Database["public"]["Tables"]["bbva_movimientos"]["Row"],
            Database["public"]["Tables"]["bbva_movimientos"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _ag09_aviso: {
        Args: {
          e: Omit<
            Database["public"]["Tables"]["banco_evidencias"]["Row"],
            Database["public"]["Tables"]["banco_evidencias"]["ComputedFields"]
          >
          seleccion: Json
        }
        Returns: Json
      }
      _ag09_comparar_lote: {
        Args: { args: Json; empresa: string; lote: Json }
        Returns: Json
      }
      _ag09_desglose: {
        Args: { p_cuenta: string; p_movimientos: string[]; p_org: string }
        Returns: Json
      }
      _ag09_emisor: {
        Args: {
          f: Omit<
            Database["public"]["Tables"]["facturas"]["Row"],
            Database["public"]["Tables"]["facturas"]["ComputedFields"]
          >
          organizacion: string
        }
        Returns: string
      }
      _ag09_extracto_rep: {
        Args: {
          detalle: Json
          e: Omit<
            Database["public"]["Tables"]["banco_evidencias"]["Row"],
            Database["public"]["Tables"]["banco_evidencias"]["ComputedFields"]
          >
          seleccion: Json
        }
        Returns: boolean
      }
      _ag09_factura_cotejada: { Args: { p_factura: string }; Returns: boolean }
      _ag09_historial_lote: { Args: { p_linea: string }; Returns: Json }
      _ag09_linea: {
        Args: { args: Json; empresa: string }
        Returns: {
          archivo: string
          autor: string
          concepto: string
          creado: string
          cuenta_id: string
          fecha: string
          huella: string
          id: string
          importe: number
          moneda: string
          ocurrencia: number
          organization_id: string
          origen: string
          referencia: string
          saldo: number | null
        }
        SetofOptions: {
          from: "*"
          to: "banco_evidencias"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _ag09_partidas: {
        Args: { cuenta: string; empresa: string; partidas: Json }
        Returns: Json
      }
      _ag09_partidas_0258: {
        Args: { cuenta: string; empresa: string; partidas: Json }
        Returns: Json
      }
      _ag09_posibilidades: {
        Args: {
          args: Json
          e: Omit<
            Database["public"]["Tables"]["banco_evidencias"]["Row"],
            Database["public"]["Tables"]["banco_evidencias"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _ag09_propuesta_nc: { Args: { p_factura: string }; Returns: Json }
      _ag09_reparto: {
        Args: {
          cuenta: string
          datos: Json
          empresa: string
          preparar: boolean
        }
        Returns: Json
      }
      _ag09_soporte: {
        Args: { p_linea: string; p_movimientos: string[] }
        Returns: boolean
      }
      _ag09_xml: {
        Args: {
          contenido: string
          f: Omit<
            Database["public"]["Tables"]["facturas"]["Row"],
            Database["public"]["Tables"]["facturas"]["ComputedFields"]
          >
          original: string
        }
        Returns: Json
      }
      _ag18_compra: {
        Args: {
          cuenta_id: string
          emb: string
          factura: string
          org_id: string
        }
        Returns: Json
      }
      _ag18_ejecutar: {
        Args: {
          p_s: Omit<
            Database["public"]["Tables"]["mcp_solicitudes"]["Row"],
            Database["public"]["Tables"]["mcp_solicitudes"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _ag18_foto: {
        Args: {
          embarques_ids: string[]
          facturas_ids: string[]
          org_id: string
        }
        Returns: Json
      }
      _ag18_revisar: {
        Args: { d: Json; org_id: string; paso: string }
        Returns: Json
      }
      _ag18_vista: { Args: { d: Json; org_id: string }; Returns: Json }
      _ag19_acceso: {
        Args: { actor: string; empresa: string }
        Returns: undefined
      }
      _ag19_ajuste: {
        Args: {
          f: Omit<
            Database["public"]["Tables"]["facturas"]["Row"],
            Database["public"]["Tables"]["facturas"]["ComputedFields"]
          >
        }
        Returns: string
      }
      _ag19_confirmar: {
        Args: {
          datos: Json
          s: Omit<
            Database["public"]["Tables"]["ag19_depositos"]["Row"],
            Database["public"]["Tables"]["ag19_depositos"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _ag19_consultar_facturas: {
        Args: { p_cliente: string; p_org: string }
        Returns: Json
      }
      _ag19_encabezado: { Args: { p_xml: string }; Returns: Json }
      _ag19_factura: {
        Args: {
          p_cliente: string
          p_documento: string
          p_org: string
          p_xml: string
        }
        Returns: Json
      }
      _ag19_fuentes: {
        Args: { actor: string; datos: Json; empresa: string }
        Returns: Json
      }
      _ag19_guardar_factura: {
        Args: {
          p_actor: string
          p_cliente: string
          p_documento: string
          p_motivo: string
          p_org: string
          p_revision: string
          p_xml: string
        }
        Returns: Json
      }
      _ag19_mcp: {
        Args: {
          a: Omit<
            Database["public"]["Tables"]["mcp_accesos"]["Row"],
            Database["public"]["Tables"]["mcp_accesos"]["ComputedFields"]
          >
          accion: string
          datos: Json
        }
        Returns: Json
      }
      _ag19_preparar: {
        Args: {
          actor: string
          conexion: string
          datos: Json
          empresa: string
          xmls: Json
        }
        Returns: Json
      }
      _ag19_presentar: {
        Args: {
          s: Omit<
            Database["public"]["Tables"]["ag19_depositos"]["Row"],
            Database["public"]["Tables"]["ag19_depositos"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _ag19_resumen: {
        Args: { actor: string; datos: Json; empresa: string; xmls: Json }
        Returns: Json
      }
      _ag19_saldo: {
        Args: { cuenta: string; empresa: string }
        Returns: number
      }
      _almacenaje_assert_operacion: {
        Args: { p_org: string }
        Returns: undefined
      }
      _apuntes_extracto_aplicar: {
        Args: { p_cuenta: string; p_datos: Json; p_org: string }
        Returns: Json
      }
      _apuntes_extracto_vista: {
        Args: { p_cuenta: string; p_datos: Json; p_org: string }
        Returns: Json
      }
      _asegurar_movimiento_pago_proveedor: {
        Args: { p_pago_id: string }
        Returns: string
      }
      _assert_cotizacion_convertible: {
        Args: { p_cotizacion_id: string; p_org: string }
        Returns: undefined
      }
      _assert_cotizacion_venta_valida: {
        Args: { p_cotizacion_id: string }
        Returns: undefined
      }
      _assert_embarque_abierto_locked: {
        Args: { p_embarque_id: string }
        Returns: string
      }
      _assert_facturapi_admin: {
        Args: { p_org_id: string }
        Returns: undefined
      }
      _assert_internal_reader: { Args: { p_org: string }; Returns: undefined }
      _assert_iva_proforma_coherente: {
        Args: { p_aplica: boolean; p_tasa: number; p_tipo: string }
        Returns: undefined
      }
      _assert_medidas_embarque: {
        Args: { p_embarque: Json }
        Returns: undefined
      }
      _assert_pago_factura_mismo_payload: {
        Args: {
          p_cuenta_bancaria_id: string
          p_factura_id: string
          p_fecha_pago: string
          p_forma_pago: string
          p_moneda: string
          p_monto: number
          p_monto_aplicado_factura: number
          p_pago_id: string
          p_tipo_cambio: number
        }
        Returns: undefined
      }
      _assert_receptor_fiscal_valido: {
        Args: { p_cliente_id: string }
        Returns: undefined
      }
      _assert_refacturador: { Args: { p_org: string }; Returns: undefined }
      _assert_relaciones_embarque: {
        Args: {
          p_cliente_id: string
          p_conceptos_costo: Json
          p_cotizacion_id: string
          p_org: string
        }
        Returns: undefined
      }
      _assert_writer: { Args: { p_org: string }; Returns: undefined }
      _assert_writer_cotizacion: { Args: { p_org: string }; Returns: undefined }
      _audit_costos_repetidos: {
        Args: { p_organization_id: string }
        Returns: Json
      }
      _audit_embarques_agregar: {
        Args: { p_hallazgos: Json; p_umbrales: Json }
        Returns: Json
      }
      _audit_embarques_umbrales: {
        Args: { p_organization_id: string }
        Returns: {
          dias_borrador_abandonado: number
          dias_cxc_vencida: number
          dias_cxp_captura: number
          dias_cxp_vencida: number
          dias_huerfano: number
          dias_prof_venc: number
          margen_min_pct: number
        }[]
      }
      _auditoria_embarques_org_base: {
        Args: { p_organization_id: string }
        Returns: Json
      }
      _auditoria_hallazgo_hash: { Args: { p_texto: string }; Returns: string }
      _banco_reintegro_conciliado: {
        Args: {
          m: Omit<
            Database["public"]["Tables"]["bbva_movimientos"]["Row"],
            Database["public"]["Tables"]["bbva_movimientos"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      _broker_actual: {
        Args: { p_broker_id: string }
        Returns: {
          activo: boolean
          comision_kam_pct: number | null
          comision_pct: number
          created_at: string
          created_by: string | null
          email: string
          id: string
          nombre: string
          organization_id: string
          updated_at: string
          user_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "crm_brokers"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _broker_comision_embarque: {
        Args: { p_embarque_id: string }
        Returns: Json
      }
      _broker_de_pago: {
        Args: { p_factura_id: string; p_org: string; p_pago_id: string }
        Returns: {
          activo: boolean
          comision_kam_pct: number | null
          comision_pct: number
          created_at: string
          created_by: string | null
          email: string
          id: string
          nombre: string
          organization_id: string
          updated_at: string
          user_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "crm_brokers"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _broker_es_despacho: { Args: { p_texto: string }; Returns: boolean }
      _broker_monto_renglon: {
        Args: { p_cobrado_mxn: number; p_embarque_id: string }
        Returns: Json
      }
      _broker_tabulador: {
        Args: { p_servicio: string }
        Returns: {
          minimo_usd: number
          pct: number
        }[]
      }
      _calcular_demoras_montos_contenedor: {
        Args: {
          p_cond_id: string
          p_dias_excedidos: number
          p_moneda_default: string
          p_org: string
          p_tipo_cont_id: string
        }
        Returns: {
          moneda_costo: string
          monto_costo: number
          monto_venta: number
        }[]
      }
      _cerrar_embarque_confirmado: {
        Args: { p_embarque_id: string; p_forzar: boolean }
        Returns: Json
      }
      _consolidacion_documental_admin: {
        Args: { p_org: string }
        Returns: undefined
      }
      _consolidacion_documental_vista: {
        Args: { p_destino: string; p_org: string; p_origen: string }
        Returns: Json
      }
      _convertir_proformas_insertar_conceptos: {
        Args: {
          p_es_consolidada: boolean
          p_factura_id: string
          p_moneda: Database["public"]["Enums"]["moneda"]
          p_org: string
          p_proforma_ids: string[]
        }
        Returns: undefined
      }
      _copiar_conceptos_factura_reemplazo: {
        Args: { p_caso_id: string; p_nueva_id: string; p_original_id: string }
        Returns: undefined
      }
      _cotizacion_es_autorizador: { Args: { p_org: string }; Returns: boolean }
      _cotizacion_margen_pct: { Args: { p_id: string }; Returns: number }
      _cotizacion_mezcla_tc: {
        Args: { p_id: string; p_ventas: Json }
        Returns: boolean
      }
      _cotizacion_tarifa_futura: {
        Args: { p_tarifa_id: string }
        Returns: boolean
      }
      _crear_embarque_replicar_conceptos: {
        Args: {
          p_conceptos_venta: Json
          p_cotizacion_id: string
          p_embarque_id: string
          p_org: string
          p_target_ids: string[]
        }
        Returns: undefined
      }
      _crm_empresa_para_conversion: {
        Args: { p_lead: string; p_oportunidad: string; p_org: string }
        Returns: string
      }
      _crm_es_pricing: { Args: { p_org: string }; Returns: boolean }
      _crm_folio_pricing_prefijo: { Args: { p_ts: string }; Returns: string }
      _crm_opcion_vigente: { Args: { p_id: string }; Returns: string }
      _crm_pricing_avisar_cambio: {
        Args: {
          p_msg: string
          p_org: string
          p_sol: string
          p_solicitante: string
          p_titulo: string
        }
        Returns: undefined
      }
      _crm_pricing_destinatarios_modo: {
        Args: { p_modo: string; p_org: string }
        Returns: string[]
      }
      _crm_pricing_es_gerente_ops: { Args: { p_org: string }; Returns: boolean }
      _crm_pricing_hay_tarifa_vigente: {
        Args: { p_id: string }
        Returns: boolean
      }
      _crm_pricing_horas: { Args: { p_complejidad: string }; Returns: number }
      _crm_pricing_horas_habiles_entre: {
        Args: { p_desde: string; p_hasta: string }
        Returns: number
      }
      _crm_pricing_horas_modo: {
        Args: { p_complejidad: string; p_servicio: string }
        Returns: number
      }
      _crm_pricing_sumar_horas_habiles: {
        Args: { p_horas: number; p_inicio: string }
        Returns: string
      }
      _crm_vincular_cotizacion_core: {
        Args: {
          p_actor_email?: string
          p_actor_id?: string
          p_cotizacion_id: string
          p_lead_id?: string
          p_oportunidad_id?: string
          p_prospecto?: Json
        }
        Returns: Json
      }
      _cxc_calcular_corte: {
        Args: { p_fecha: string; p_org: string }
        Returns: Json
      }
      _cxc_dato_fuente: {
        Args: { p_dato: Json; p_fuente: string }
        Returns: Json
      }
      _cxc_fecha_fuente: {
        Args: { p_dato: Json; p_fuente: string }
        Returns: string
      }
      _cxc_filas_al_corte: {
        Args: { p_fecha: string; p_org: string }
        Returns: Json
      }
      _cxc_org_contador: { Args: { p_org: string }; Returns: string }
      _cxp_anchor_fase_o: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      _cxp_desvincular_por_rechazo: {
        Args: { p_id: string; p_motivo: string }
        Returns: Json
      }
      _cxp_validar_aprobacion: {
        Args: { p_factura_id: string; p_justificacion?: string }
        Returns: undefined
      }
      _dashboard_details_calc: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      _dashboard_summary_calc: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      _docs_requeridos_por_estado: {
        Args: { p_estado: string; p_modo: string }
        Returns: string[]
      }
      _embarque_aplicar_tarifa_decidida: {
        Args: {
          p_cotizacion_id: string
          p_embarque_id: string
          p_tarifa_id_aplicada: string
        }
        Returns: number
      }
      _embarque_delta_tarifa_sustituida: {
        Args: { p_cotizacion_id: string; p_tarifa_id_aplicada: string }
        Returns: Json
      }
      _embarque_soporte: {
        Args: { p_documento: string; p_embarque: string; p_org: string }
        Returns: string
      }
      _es_concepto_demora: {
        Args: { p_origen: string; p_texto: string }
        Returns: boolean
      }
      _es_rol_interno: { Args: Record<PropertyKey, never>; Returns: boolean }
      _evaluar_documento_isr_resico: {
        Args: { p_cliente_id: string; p_conceptos: Json; p_org_id: string }
        Returns: Json
      }
      _evaluar_isr_resico: {
        Args: {
          p_ambiente: string
          p_cantidad: number
          p_cliente_id: string
          p_org_id: string
          p_precio_unitario: number
          p_tipo_iva: string
        }
        Returns: Json
      }
      _fecha_entrega_efectiva: {
        Args: { p_embarque: string; p_org: string }
        Returns: string
      }
      _flete_unitario_revalidacion: {
        Args: {
          p_cantidad_original: number
          p_org: string
          p_peso: number
          p_tarifa_id: string
          p_volumen: number
        }
        Returns: number
      }
      _fx_aplicar: {
        Args: {
          p_clave: string
          p_datos: Json
          p_org: string
          p_version: string
        }
        Returns: Json
      }
      _fx_apunte_existente: {
        Args: {
          e: Omit<
            Database["public"]["Tables"]["banco_evidencias"]["Row"],
            Database["public"]["Tables"]["banco_evidencias"]["ComputedFields"]
          >
          p_traspaso: string
        }
        Returns: Json
      }
      _fx_bloquear: {
        Args: { p_abono: string; p_cargo: string; p_org: string }
        Returns: undefined
      }
      _fx_concepto_bbva: {
        Args: {
          e: Omit<
            Database["public"]["Tables"]["banco_evidencias"]["Row"],
            Database["public"]["Tables"]["banco_evidencias"]["ComputedFields"]
          >
        }
        Returns: string[]
      }
      _fx_contraparte_previa: { Args: { p_linea: string }; Returns: string }
      _fx_decidir: {
        Args: { p_accion: string; p_datos: Json; p_org: string }
        Returns: Json
      }
      _fx_detalle: { Args: { p_id: string; p_org: string }; Returns: Json }
      _fx_evidencia_vigente: {
        Args: { p_fin: string; p_inicio: string; p_org: string }
        Returns: {
          archivo: string
          autor: string
          concepto: string
          creado: string
          cuenta_id: string
          fecha: string
          huella: string
          id: string
          importe: number
          moneda: string
          ocurrencia: number
          organization_id: string
          origen: string
          referencia: string
          saldo: number | null
        }[]
        SetofOptions: {
          from: "*"
          to: "banco_evidencias"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      _fx_extremo: {
        Args: {
          e: Omit<
            Database["public"]["Tables"]["banco_evidencias"]["Row"],
            Database["public"]["Tables"]["banco_evidencias"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _fx_lineas: {
        Args: { p_fin: string; p_inicio: string; p_org: string }
        Returns: {
          archivo: string
          autor: string
          concepto: string
          creado: string
          cuenta_id: string
          fecha: string
          huella: string
          id: string
          importe: number
          moneda: string
          ocurrencia: number
          organization_id: string
          origen: string
          referencia: string
          saldo: number | null
        }[]
        SetofOptions: {
          from: "*"
          to: "banco_evidencias"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      _fx_par: {
        Args: {
          e: Omit<
            Database["public"]["Tables"]["banco_evidencias"]["Row"],
            Database["public"]["Tables"]["banco_evidencias"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _fx_pares: { Args: { p_datos: Json; p_org: string }; Returns: Json }
      _fx_periodo: {
        Args: {
          p_destino: string
          p_fecha: string
          p_org: string
          p_origen: string
        }
        Returns: boolean
      }
      _fx_publicar: { Args: { p_par: Json }; Returns: Json }
      _fx_reservar: {
        Args: { p_datos: Json; p_org: string }
        Returns: undefined
      }
      _fx_revertir: {
        Args: {
          p_id: string
          p_motivo: string
          p_org: string
          p_version: string
        }
        Returns: Json
      }
      _fx_vista: { Args: { p_datos: Json; p_org: string }; Returns: Json }
      _h14_assert_actor_baja_embarque: {
        Args: { p_embarque_id: string }
        Returns: string
      }
      _h14_cxp_baja_embarque: {
        Args: { p_embarque_id: string; p_org: string }
        Returns: string[]
      }
      _h14_dependencias_baja_embarque: {
        Args: { p_ejemplos?: boolean; p_embarque_id: string; p_org: string }
        Returns: Json
      }
      _h14_documento_bloqueante_baja: {
        Args: { p_id: string; p_org: string; p_tipo: string }
        Returns: boolean
      }
      _h14_embarque_visible_actor_baja: {
        Args: { p_embarque: string; p_org: string }
        Returns: boolean
      }
      _h14_facturas_baja_embarque: {
        Args: { p_embarque_id: string; p_org: string; p_proformas: string[] }
        Returns: string[]
      }
      _h14_fila_bloqueante_baja: {
        Args: { p_fila: Json; p_org: string; p_tabla: string }
        Returns: boolean
      }
      _h14_grafo_fila_baja: {
        Args: { p_fila: Json; p_org: string; p_tabla: string }
        Returns: string[]
      }
      _h14_lock_grafo_baja_embarque: {
        Args: { p_esperar: boolean; p_org: string }
        Returns: undefined
      }
      _h14_mutex_baja_embarque: {
        Args: { p_esperar?: boolean; p_org: string }
        Returns: undefined
      }
      _h14_proformas_baja_embarque: {
        Args: { p_embarque_id: string; p_org: string }
        Returns: string[]
      }
      _h14_validar_actor_org_baja: {
        Args: { p_org: string }
        Returns: undefined
      }
      _h14_validar_fila_org_baja: {
        Args: { p_fila: Json; p_org: string; p_tabla: string }
        Returns: undefined
      }
      _isr_armar_consolidacion_proformas: {
        Args: {
          p_cliente_id: string
          p_embarque_id: string
          p_org: string
          p_proforma_ids: string[]
        }
        Returns: Json
      }
      _isr_base_revision_venta: { Args: { p_linea: Json }; Returns: Json }
      _isr_concepto_proforma_normal: { Args: { p_linea: Json }; Returns: Json }
      _isr_consolidar_proformas: {
        Args: {
          p_cliente_id: string
          p_embarque_id: string
          p_ids: string[]
          p_org: string
        }
        Returns: string
      }
      _isr_convertir_proforma_a_facturas: {
        Args: {
          p_dias: number
          p_fecha: string
          p_forma: string
          p_metodo: string
          p_notas: string
          p_proforma_id: string
          p_serie_id: string
          p_uso: string
        }
        Returns: string[]
      }
      _isr_documento_habilitado: {
        Args: { p_org_id: string }
        Returns: boolean
      }
      _isr_insertar_conceptos_factura: {
        Args: {
          p_es_consolidada: boolean
          p_factura_id: string
          p_moneda: Database["public"]["Enums"]["moneda"]
          p_org: string
          p_proforma_id: string
        }
        Returns: undefined
      }
      _isr_insertar_grupos_consolidacion: {
        Args: {
          p_conceptos: Json
          p_embarque_id: string
          p_org: string
          p_proforma_id: string
        }
        Returns: undefined
      }
      _isr_notas_credito_vigentes: {
        Args: {
          p_excluir: string
          p_factura: Omit<
            Database["public"]["Tables"]["facturas"]["Row"],
            Database["public"]["Tables"]["facturas"]["ComputedFields"]
          >
        }
        Returns: {
          isr_aplicado: number
          isr_reservado: number
          iva_aplicado: number
          iva_reservado: number
          neto_aplicado: number
          neto_reservado: number
        }[]
      }
      _isr_plan_revision_embarque: {
        Args: {
          p_cliente_id: string
          p_conceptos_venta: Json
          p_embarque_id: string
        }
        Returns: Json
      }
      _isr_proyectar_retenciones_rep: {
        Args: {
          p_factura: Omit<
            Database["public"]["Tables"]["facturas"]["Row"],
            Database["public"]["Tables"]["facturas"]["ComputedFields"]
          >
        }
        Returns: {
          pago_id: string
          ret_isr: number
          ret_iva: number
        }[]
      }
      _isr_rep_confirmado_webhook: {
        Args: {
          p_ambiente: string
          p_claim: string
          p_id_remoto: string
          p_org: string
          p_pago: string
        }
        Returns: boolean
      }
      _isr_revisar_factura_emision: {
        Args: { p_factura_id: string }
        Returns: Json
      }
      _isr_snapshot_documento: {
        Args: {
          p_ambiente: string
          p_cliente_id: string
          p_conceptos: Json
          p_org_id: string
        }
        Returns: Json
      }
      _isr_snapshot_proforma_normal: {
        Args: {
          p_cliente_id: string
          p_concepto_ids: string[]
          p_embarque_id: string
          p_org_id: string
        }
        Returns: Json
      }
      _isr_totales_nota_credito: {
        Args: { p_conceptos: Json }
        Returns: {
          iva: number
          ret_isr: number
          ret_iva: number
          subtotal: number
          total: number
        }[]
      }
      _isr_validar_conversion_proforma: {
        Args: { p_proforma_id: string }
        Returns: Json
      }
      _isr_validar_estado_timbrado_factura: {
        Args: {
          p_new: Omit<
            Database["public"]["Tables"]["facturas"]["Row"],
            Database["public"]["Tables"]["facturas"]["ComputedFields"]
          >
          p_old: Omit<
            Database["public"]["Tables"]["facturas"]["Row"],
            Database["public"]["Tables"]["facturas"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      _isr_validar_vinculo_proforma_normal: {
        Args: { p_anterior: Json; p_nuevo: Json }
        Returns: undefined
      }
      _liberar_conceptos_proforma_portal: {
        Args: { p_org_id: string; p_proforma_id: string }
        Returns: number
      }
      _lock_cuenta_bancaria: {
        Args: { p_cuenta_id: string }
        Returns: {
          esta_activa: boolean
          moneda_txt: string
          org_id: string
        }[]
      }
      _log_provisioning_step: {
        Args: {
          p_accion: string
          p_detalles?: Json
          p_entidad: string
          p_filas: number
          p_org_id: string
          p_source: string
        }
        Returns: undefined
      }
      _lote_consultar: { Args: { d: Json; org_: string }; Returns: Json }
      _lote_pendiente: {
        Args: { lote_: string; org_: string; pago_: string }
        Returns: boolean
      }
      _lote_revision: { Args: { lote_: string; org_: string }; Returns: Json }
      _mcp_aplicar: {
        Args: {
          p_s: Omit<
            Database["public"]["Tables"]["mcp_solicitudes"]["Row"],
            Database["public"]["Tables"]["mcp_solicitudes"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _mcp_aplicar_0220: {
        Args: {
          p_s: Omit<
            Database["public"]["Tables"]["mcp_solicitudes"]["Row"],
            Database["public"]["Tables"]["mcp_solicitudes"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _mcp_aplicar_revision_individual: {
        Args: {
          p_s: Omit<
            Database["public"]["Tables"]["mcp_solicitudes"]["Row"],
            Database["public"]["Tables"]["mcp_solicitudes"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _mcp_cobertura_bancaria: {
        Args: { p_datos: Json; p_org: string }
        Returns: Json
      }
      _mcp_consulta: { Args: { p_datos: Json; p_org: string }; Returns: Json }
      _mcp_consulta_0220: {
        Args: { p_datos: Json; p_org: string }
        Returns: Json
      }
      _mcp_consulta_0258: {
        Args: { p_datos: Json; p_org: string }
        Returns: Json
      }
      _mcp_consulta_antes_fx: {
        Args: { p_datos: Json; p_org: string }
        Returns: Json
      }
      _mcp_correccion_cobro: {
        Args: { args: Json; org_: string }
        Returns: Json
      }
      _mcp_detalle_bancario: {
        Args: { p_datos: Json; p_org: string }
        Returns: Json
      }
      _mcp_detalle_linea_bancaria: {
        Args: {
          e: Omit<
            Database["public"]["Tables"]["banco_evidencias"]["Row"],
            Database["public"]["Tables"]["banco_evidencias"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _mcp_documentos: { Args: { args: Json; org_: string }; Returns: Json }
      _mcp_envios: { Args: { args: Json; org_: string }; Returns: Json }
      _mcp_estado_bancario: {
        Args: {
          e: Omit<
            Database["public"]["Tables"]["banco_estados"]["Row"],
            Database["public"]["Tables"]["banco_estados"]["ComputedFields"]
          >
          v: Omit<
            Database["public"]["Tables"]["banco_versiones"]["Row"],
            Database["public"]["Tables"]["banco_versiones"]["ComputedFields"]
          >
          vinculo: Omit<
            Database["public"]["Tables"]["lp_connections"]["Row"],
            Database["public"]["Tables"]["lp_connections"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _mcp_linea_pagina: {
        Args: {
          dpage: number
          e: Omit<
            Database["public"]["Tables"]["banco_evidencias"]["Row"],
            Database["public"]["Tables"]["banco_evidencias"]["ComputedFields"]
          >
          event_: string
          h: number
        }
        Returns: Json
      }
      _mcp_perfil: { Args: { p_actor: string; p_org: string }; Returns: Json }
      _mcp_rep_banco: {
        Args: {
          p: Omit<
            Database["public"]["Tables"]["pagos_factura"]["Row"],
            Database["public"]["Tables"]["pagos_factura"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _mcp_rep_estado: {
        Args: {
          a: Omit<
            Database["public"]["Tables"]["mcp_accesos"]["Row"],
            Database["public"]["Tables"]["mcp_accesos"]["ComputedFields"]
          >
          datos: Json
        }
        Returns: Json
      }
      _mcp_rep_fuente: {
        Args: { cuenta_: string; org_: string; original_: string }
        Returns: Json
      }
      _mcp_rep_fuente_v2: {
        Args: { cuenta_: string; org_: string; original_: string }
        Returns: Json
      }
      _mcp_rep_habilitado: {
        Args: {
          a: Omit<
            Database["public"]["Tables"]["mcp_accesos"]["Row"],
            Database["public"]["Tables"]["mcp_accesos"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      _mcp_rep_preparar: {
        Args: {
          a: Omit<
            Database["public"]["Tables"]["mcp_accesos"]["Row"],
            Database["public"]["Tables"]["mcp_accesos"]["ComputedFields"]
          >
          d: Json
        }
        Returns: Json
      }
      _mcp_resumen: { Args: { p_datos: Json; p_org: string }; Returns: Json }
      _mcp_resumen_0220: {
        Args: { p_datos: Json; p_org: string }
        Returns: Json
      }
      _mcp_resumen_0258: {
        Args: { p_datos: Json; p_org: string }
        Returns: Json
      }
      _mcp_resumen_antes_fx: {
        Args: { p_datos: Json; p_org: string }
        Returns: Json
      }
      _mcp_resumen_vinculos: {
        Args: { p_datos: Json; p_org: string }
        Returns: Json
      }
      _mcp_revision_individual: {
        Args: { p_datos: Json; p_org: string }
        Returns: Json
      }
      _movimiento_original_anticipo_aplicado: {
        Args: { p_pago_id: string }
        Returns: string
      }
      _nc_aplicadas_moneda_factura: {
        Args: { p_factura_id: string }
        Returns: number
      }
      _nc_factor_moneda_factura: {
        Args: {
          p_f_moneda: string
          p_f_tc: number
          p_nc_moneda: string
          p_nc_tc: number
        }
        Returns: number
      }
      _notificar_demora_por_autorizar: {
        Args: { p_embarque: string; p_org: string; p_texto: string }
        Returns: undefined
      }
      _perfil_fiscal_emisor_resultado: {
        Args: {
          p_cred: Omit<
            Database["public"]["Tables"]["facturapi_credenciales"]["Row"],
            Database["public"]["Tables"]["facturapi_credenciales"]["ComputedFields"]
          >
          p_perfil: Omit<
            Database["public"]["Tables"]["perfiles_fiscales_emisor"]["Row"],
            Database["public"]["Tables"]["perfiles_fiscales_emisor"]["ComputedFields"]
          >
          p_rfc_empresa: string
        }
        Returns: Json
      }
      _puede_asignar_coordinador: { Args: { p_org: string }; Returns: boolean }
      _recalc_anticipo_saldo: {
        Args: { p_anticipo_id: string }
        Returns: undefined
      }
      _recalc_estado_proveedor_factura: {
        Args: { p_factura_id: string }
        Returns: undefined
      }
      _recompute_totales_embarque: {
        Args: { p_embarque_id: string }
        Returns: undefined
      }
      _refact_reps_bloqueantes: {
        Args: { p_factura_id: string }
        Returns: {
          bloqueantes: number
          en_verificacion: number
        }[]
      }
      _refact_validar_abono: {
        Args: {
          p_pago: Omit<
            Database["public"]["Tables"]["pagos_factura"]["Row"],
            Database["public"]["Tables"]["pagos_factura"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      _rep_agrupado_abono: {
        Args: {
          cuenta: Omit<
            Database["public"]["Tables"]["cuentas_bancarias"]["Row"],
            Database["public"]["Tables"]["cuentas_bancarias"]["ComputedFields"]
          >
          m: Omit<
            Database["public"]["Tables"]["bbva_movimientos"]["Row"],
            Database["public"]["Tables"]["bbva_movimientos"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      _rep_agrupado_acceso: {
        Args: { conexion: string; empresa: string; usuario: string }
        Returns: string
      }
      _rep_agrupado_admite_extracto: {
        Args: {
          e: Omit<
            Database["public"]["Tables"]["banco_evidencias"]["Row"],
            Database["public"]["Tables"]["banco_evidencias"]["ComputedFields"]
          >
          m: Omit<
            Database["public"]["Tables"]["bbva_movimientos"]["Row"],
            Database["public"]["Tables"]["bbva_movimientos"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      _rep_agrupado_estado: {
        Args: { cuenta_: string; movimiento_: string; org_: string }
        Returns: Json
      }
      _rep_agrupado_habilitado: {
        Args: {
          a: Omit<
            Database["public"]["Tables"]["mcp_accesos"]["Row"],
            Database["public"]["Tables"]["mcp_accesos"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      _rep_agrupado_org_lectura: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      _rep_agrupado_originales: {
        Args: {
          emisor: string
          m: Omit<
            Database["public"]["Tables"]["bbva_movimientos"]["Row"],
            Database["public"]["Tables"]["bbva_movimientos"]["ComputedFields"]
          >
          resumen: Json
          xmls: Json
        }
        Returns: Json
      }
      _rep_agrupado_previo: {
        Args: { claves: string[]; empresa: string; proveedor: string }
        Returns: boolean
      }
      _rep_agrupado_timbre: {
        Args: {
          datos: Json
          r: Omit<
            Database["public"]["Tables"]["rep_agrupados"]["Row"],
            Database["public"]["Tables"]["rep_agrupados"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      _rep_agrupado_xml: {
        Args: {
          contenido: string
          dia: string
          emisor: string
          receptor: string
        }
        Returns: Json
      }
      _rep_validar_fiscal: {
        Args: { d: Json; fiscal: Json; manual: boolean }
        Returns: undefined
      }
      _reprocesar_comisiones_org: {
        Args: { p_org: string }
        Returns: {
          procesadas: number
          resueltas: number
        }[]
      }
      _resolver_proveedor_por_nombre: {
        Args: { p_nombre: string; p_org: string }
        Returns: string
      }
      _revisar_lote_cobro: {
        Args: {
          p_lote_id: string
          p_motivo: string
          p_org: string
          p_pago_id: string
        }
        Returns: Json
      }
      _rfc_valido: {
        Args: { p_permitir_generico?: boolean; p_rfc: string }
        Returns: boolean
      }
      _saldo_factura_calc: { Args: { p_factura_id: string }; Returns: number }
      _seed_demo_limpiar_financiero: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      _tasa_iva_canonica: {
        Args: {
          p_aplica_iva: boolean
          p_tasa_global?: number
          p_tasa_iva_aplicada: number
          p_tipo_iva: string
        }
        Returns: number
      }
      _tipo_iva_desde_tasa: {
        Args: { _aplica_iva: boolean; _tasa: number }
        Returns: string
      }
      _totales_cierre_embarque: {
        Args: { p_embarque: string; p_org: string }
        Returns: Json
      }
      _totales_factura_resico_agrupados: {
        Args: { p_factura_id: string }
        Returns: {
          iva: number
          ret_isr: number
          ret_iva: number
          subtotal: number
        }[]
      }
      _validar_fecha_entrega: {
        Args: { p_fecha: string; p_llegada: string }
        Returns: undefined
      }
      _venta_facturada_por_embarque: {
        Args: { p_org: string }
        Returns: {
          embarque_id: string
          moneda: string
          venta_doc: number
          venta_mxn: number
        }[]
      }
      a_mxn: {
        Args: {
          p_eur_mxn: number
          p_moneda: string
          p_monto: number
          p_usd_mxn: number
        }
        Returns: number
      }
      a_mxn_doc: {
        Args: {
          _fecha: string
          _moneda: string
          _monto: number
          _tc_documento?: number
          _tc_embarque?: number
        }
        Returns: number
      }
      abrir_caso_refacturacion: {
        Args: {
          p_cliente_destino_id: string
          p_factura_id: string
          p_motivo?: string
          p_ruta_fiscal?: string
        }
        Returns: string
      }
      absorber_espejos_importacion: {
        Args: { p_cuenta_bancaria_id: string; p_filas: Json }
        Returns: Json
      }
      aceptar_cotizacion_version: {
        Args: { p_cotizacion_id: string }
        Returns: Json
      }
      aceptar_proforma_sin_autorizacion: {
        Args: { p_proforma_id: string }
        Returns: Json
      }
      activar_historial_cxc: {
        Args: { p_evidencia: string; p_org: string }
        Returns: string
      }
      actividad_embarque: {
        Args: { p_embarque_id: string }
        Returns: {
          accion: string
          categoria: string
          dedupe_key: string
          descripcion: string
          detalles: Json
          fecha: string
          id: string
          moneda: string
          monto: number
          ref_id: string
          ref_tipo: string
          tipo: string
          titulo: string
          usuario: string
        }[]
      }
      actualizar_cierre_periodo: {
        Args: { p_fecha: string; p_motivo?: string; p_org: string }
        Returns: undefined
      }
      actualizar_cotizacion_costos: {
        Args: {
          p_costos: Json
          p_cotizacion_id: string
          p_expected_updated_at?: string
          p_request_id?: string
        }
        Returns: Json
      }
      actualizar_datos_entrante: {
        Args: {
          p_documento_id: string
          p_moneda_declarada: string
          p_monto_declarado: number
          p_nota: string
          p_proveedor_id: string
          p_sin_costo_capturado: boolean
        }
        Returns: undefined
      }
      actualizar_embarque_completo: {
        Args: {
          p_conceptos_costo?: Json
          p_conceptos_venta?: Json
          p_embarque: Json
          p_embarque_id: string
          p_expected_updated_at?: string
          p_request_id?: string
        }
        Returns: Json
      }
      actualizar_embarque_con_contenedores: {
        Args: {
          p_conceptos_costo: Json
          p_conceptos_venta: Json
          p_contenedores?: Json
          p_embarque: Json
          p_embarque_id: string
          p_expected_updated_at?: string
          p_request_id?: string
        }
        Returns: Json
      }
      actualizar_estado_cliente_proforma: {
        Args: { p_motivo?: string; p_proforma_id: string; p_respuesta: string }
        Returns: Json
      }
      actualizar_pago_proveedor_atomico: {
        Args: {
          p_cuenta_bancaria_id?: string
          p_diferencia_cambiaria_mxn?: number
          p_expected_updated_at?: string
          p_fecha_pago: string
          p_metodo_pago: string
          p_moneda: string
          p_monto: number
          p_notas?: string
          p_pago_id: string
          p_referencia?: string
          p_tipo_cambio_usd: number
        }
        Returns: Json
      }
      actualizar_tarifa_con_recargos_rpc: {
        Args: { p_id: string; p_recargos: Json; p_tarifa: Json }
        Returns: undefined
      }
      actualizar_tc_embarque_dof: {
        Args: { _embarque_id: string; _fecha?: string }
        Returns: Json
      }
      adjuntar_xml_entrante_verificado: {
        Args: {
          p_actor: string
          p_documento_id: string
          p_fecha_emision?: string
          p_folio_serie?: string
          p_moneda_detectada?: string
          p_rfc_emisor?: string
          p_subtotal_detectado?: number
          p_total_detectado?: number
          p_uuid_fiscal?: string
          p_xml_hash: string
          p_xml_nombre: string
          p_xml_path: string
        }
        Returns: undefined
      }
      adjuntar_xml_factura_entrante: {
        Args: {
          p_documento_id: string
          p_fecha_emision?: string
          p_folio_serie?: string
          p_moneda_detectada?: string
          p_rfc_emisor?: string
          p_total_detectado?: number
          p_uuid_fiscal?: string
          p_xml_hash: string
          p_xml_nombre: string
          p_xml_path: string
        }
        Returns: undefined
      }
      ag06_pago_historico: {
        Args: {
          p_clave?: string
          p_datos: Json
          p_org: string
          p_revisado?: boolean
          p_version?: string
        }
        Returns: Json
      }
      ag06_propuesta: {
        Args: {
          p_accion: string
          p_factura?: string
          p_id: string
          p_version?: string
        }
        Returns: Json
      }
      ag06_reasignar: {
        Args: {
          p_costo?: string
          p_destino: string
          p_factura: string
          p_intento?: string
          p_motivo?: string
          p_version?: string
        }
        Returns: Json
      }
      ag09_fiscal: {
        Args: { p_accion: string; p_datos: Json; p_factura: string }
        Returns: Json
      }
      ag19_consultar_facturas: { Args: { p_cliente: string }; Returns: Json }
      ag19_erp: { Args: { p_accion: string; p_datos: Json }; Returns: Json }
      ag19_preparar_web: {
        Args: { p_actor: string; p_datos: Json; p_org: string; p_xmls: Json }
        Returns: Json
      }
      agente_aprobar_tarifa: {
        Args: { _estado: string; _motivo?: string; _tarifa_id: string }
        Returns: undefined
      }
      alertas_sistema_pending_count: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      almacenaje_calcular_cargos: {
        Args: { p_servicio_id: string }
        Returns: Json
      }
      almacenaje_confirmar_cargos: {
        Args: { p_request_id: string; p_servicio_id: string }
        Returns: Json
      }
      almacenaje_confirmar_ingreso: {
        Args: { p_fecha: string; p_request_id: string; p_servicio_id: string }
        Returns: Json
      }
      almacenaje_resolver_salida: {
        Args: {
          p_decision: string
          p_fecha_real: string
          p_motivo: string
          p_salida_id: string
        }
        Returns: Json
      }
      almacenaje_solicitar_salida: {
        Args: {
          p_comentario: string
          p_fecha: string
          p_request_id: string
          p_servicio_id: string
        }
        Returns: Json
      }
      aplicar_anticipo_a_factura: {
        Args: {
          p_anticipo_id: string
          p_factura_id: string
          p_fecha_aplicacion?: string
          p_monto: number
          p_request_id?: string
        }
        Returns: {
          anticipo_id: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          fecha_aplicacion: string
          id: string
          moneda_aplicada: Database["public"]["Enums"]["moneda"]
          monto_aplicado: number
          organization_id: string
          pago_proveedor_id: string
          proveedor_factura_id: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "anticipos_aplicaciones"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      aplicar_evaluacion_isr_factura_manual: {
        Args: { p_factura_id: string }
        Returns: undefined
      }
      aplicar_plantilla_cotizacion: {
        Args: { _plantilla_id: string }
        Returns: Json
      }
      app_logs_health_summary: {
        Args: { p_hours?: number }
        Returns: {
          errors: number
          fn: string
          last_error_ts: string
          last_ts: string
          p50_ms: number
          p95_ms: number
          total: number
          warns: number
        }[]
      }
      app_logs_health_timeline: {
        Args: { p_buckets?: number; p_hours?: number }
        Returns: {
          bucket: string
          errors: number
          total: number
          warns: number
        }[]
      }
      aprobar_ajuste_consolidacion_proforma: {
        Args: { p_huella: string; p_proforma_id: string }
        Returns: Json
      }
      aprobar_factura_proveedor: {
        Args: {
          p_aprobar: boolean
          p_expected_updated_at?: string
          p_id: string
          p_motivo?: string
        }
        Returns: {
          aprobacion_heredada: boolean
          aprobada_at: string | null
          aprobada_por: string | null
          archivo_pdf_url: string | null
          archivo_xml_url: string | null
          cancelada_por: string | null
          categoria_presupuesto_id: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          dias_credito: number
          embarque_id: string | null
          estado: Database["public"]["Enums"]["estado_proveedor_factura"]
          estado_aprobacion: Database["public"]["Enums"]["estado_aprobacion_factura_proveedor"]
          estado_captura: string
          fecha_cancelacion: string | null
          fecha_emision: string
          fecha_programada_pago: string | null
          fecha_vencimiento: string | null
          folio_interno: string
          folio_proveedor: string
          id: string
          ieps: number
          iva: number
          justificacion_sin_vinculo: string | null
          moneda: Database["public"]["Enums"]["moneda"]
          motivo_cancelacion: string | null
          motivo_rechazo: string | null
          notas: string
          organization_id: string
          origen_carga: string
          proveedor_id: string
          proveedor_nombre: string
          retenciones: number
          rfc_proveedor: string | null
          subtotal: number
          tipo_cambio_usd: number
          total: number
          updated_at: string
          uuid_estatus_sat: string | null
          uuid_fiscal: string | null
          uuid_verificado: boolean | null
          uuid_verificado_fecha: string | null
        }
        SetofOptions: {
          from: "*"
          to: "proveedor_facturas"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      aprobar_liquidacion_comision: {
        Args: { p_liquidacion_id: string }
        Returns: {
          aprobada_at: string | null
          aprobada_por: string | null
          cancelada_at: string | null
          cancelada_por: string | null
          creada_por: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          estado: string
          fecha_pago: string | null
          id: string
          metodo_pago: string | null
          motivo_cancelacion: string | null
          notas: string | null
          organization_id: string
          periodo: string
          referencia: string | null
          total_mxn: number
          updated_at: string
          vendedora_id: string
        }
        SetofOptions: {
          from: "*"
          to: "liquidaciones_comision"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      aprobar_nota_credito_proveedor: {
        Args: { _nc_id: string }
        Returns: undefined
      }
      aprobar_proveedor_provisional: {
        Args: { p_proveedor_id: string }
        Returns: undefined
      }
      archivar_version_cotizacion: {
        Args: { p_cotizacion_id: string; p_motivo?: string }
        Returns: number
      }
      asegurar_movimiento_cobro_factura: {
        Args: { p_pago_id: string }
        Returns: Json
      }
      asignar_conceptos_a_proforma: {
        Args: { p_concepto_ids: string[]; p_proforma_id: string }
        Returns: {
          aceptada_at: string | null
          aceptada_por: string | null
          ajuste_consolidacion_aprobado_at: string | null
          ajuste_consolidacion_aprobado_por: string | null
          bl_master: string | null
          cliente_id: string
          cliente_nombre: string
          conceptos_fiscales: Json | null
          consolidada_en: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          dias_credito: number | null
          embarque_id: string | null
          embarques_ids: string[] | null
          enviada_at: string | null
          enviada_por: string | null
          es_consolidada: boolean
          estado_aprobacion: string
          estado_cliente: string
          estado_proforma: string
          estado_revision: string
          evaluacion_fiscal: Json | null
          expediente: string
          factura_id: string | null
          factura_secundaria_id: string | null
          fecha_emision: string
          fecha_facturacion: string | null
          folio_factura_externa: string | null
          id: string
          iva_mxn: number
          iva_usd: number
          motivo_rechazo: string | null
          notas: string | null
          numero: string
          operador: string | null
          organization_id: string
          origen: string | null
          proformas_origen: string[] | null
          rechazada_at: string | null
          snapshot_emision: Json | null
          subtotal_mxn: number
          subtotal_usd: number
          tasa_iva_aplicada: number
          token_expira_at: string | null
          token_publico: string | null
          total_mxn: number
          total_usd: number
          ultimo_envio_email: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "proformas"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      asignar_coordinador_cliente: {
        Args: { p_cliente_id: string; p_coordinador_id: string }
        Returns: undefined
      }
      assert_proformas_moneda_soportada: {
        Args: { p_proforma_ids: string[] }
        Returns: undefined
      }
      assert_transicion_embarque: {
        Args: {
          p_actual: Database["public"]["Enums"]["estado_embarque"]
          p_expediente: string
          p_nuevo: Database["public"]["Enums"]["estado_embarque"]
        }
        Returns: undefined
      }
      atribucion_costos_conciliacion: {
        Args: { p_embarque_id: string }
        Returns: Json
      }
      auditar_consistencia_cobranza: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      auditoria_capturar_snapshot: {
        Args: { p_organization_id: string }
        Returns: string
      }
      auditoria_embarques_org:
        | { Args: Record<PropertyKey, never>; Returns: Json }
        | { Args: { p_organization_id: string }; Returns: Json }
      auditoria_pendientes_count: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      auditoria_pfc_huerfanos: {
        Args: Record<PropertyKey, never>
        Returns: {
          concepto_costo_id_huerfano: string
          descripcion: string
          embarque_id: string
          expediente: string
          folio_interno: string
          monto: number
          organization_id: string
          pfc_id: string
          proveedor_factura_id: string
        }[]
      }
      autorizar_cotizacion: {
        Args: { p_id: string; p_motivo?: string }
        Returns: Json
      }
      autorizar_demora: {
        Args: {
          p_concepto_id: string
          p_decision: string
          p_moneda_revisada: string
          p_monto_revisado: number
          p_motivo?: string
          p_revision: string
          p_tipo: string
        }
        Returns: Json
      }
      avanzar_estado_embarque: {
        Args: {
          p_descripcion_evento: string
          p_embarque_id: string
          p_nuevo_estado: string
          p_request_id?: string
          p_tipo_evento: string
          p_usuario_email: string
        }
        Returns: Json
      }
      backfill_conceptos_venta_facturados: {
        Args: Record<PropertyKey, never>
        Returns: {
          conceptos_actualizados: number
          embarques_afectados: number
          organization_id: string
        }[]
      }
      backfill_proformas_aceptadas: {
        Args: Record<PropertyKey, never>
        Returns: {
          organization_id: string
          proformas_actualizadas: number
        }[]
      }
      backfill_tc_dof_documentos: {
        Args: { _simulacion?: boolean }
        Returns: {
          actualizados: number
          tabla: string
        }[]
      }
      banco_contar_pendientes_pago: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      banco_corregir_cobro: {
        Args: {
          p_cuenta: string
          p_motivo: string
          p_pago: string
          p_version: string
        }
        Returns: Json
      }
      banco_corregir_lote: {
        Args: { p_datos: Json; p_linea: string; p_movimiento: string }
        Returns: Json
      }
      banco_corregir_pago_proveedor: {
        Args: {
          p_cuenta: string
          p_fecha: string
          p_motivo: string
          p_pago: string
          p_version: string
        }
        Returns: Json
      }
      banco_estado_pdf: {
        Args: { p_accion: string; p_cuenta: string; p_datos: Json }
        Returns: Json
      }
      banco_estado_pdf_0230: {
        Args: { p_accion: string; p_cuenta: string; p_datos: Json }
        Returns: Json
      }
      banco_expediente_cobro: {
        Args: { p_accion: string; p_datos: Json; p_linea: string }
        Returns: Json
      }
      banco_operar: {
        Args: { p_accion: string; p_cuenta: string; p_datos: Json }
        Returns: Json
      }
      banco_pdf_evaluar: {
        Args: {
          e: Omit<
            Database["public"]["Tables"]["banco_estados"]["Row"],
            Database["public"]["Tables"]["banco_estados"]["ComputedFields"]
          >
          l: Json
          previa: number
        }
        Returns: Json
      }
      banco_pdf_para_ia: {
        Args: {
          p_actor: string
          p_cuenta: string
          p_empresa: string
          p_id: string
        }
        Returns: {
          cuenta_id: string
          desde: string
          destino: string
          digest: string
          disponible: string
          enlace: string
          entregada: number
          hasta: string
          id: string
          moneda: string
          motivo: string | null
          motivo_retiro: string | null
          organization_id: string
          reserva: string | null
          rfc: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "banco_estados"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      banco_pdf_proyectar: {
        Args: {
          e: Omit<
            Database["public"]["Tables"]["banco_estados"]["Row"],
            Database["public"]["Tables"]["banco_estados"]["ComputedFields"]
          >
          l: Json
        }
        Returns: undefined
      }
      banco_pdf_sellar: {
        Args: {
          p_actor: string
          p_cuenta: string
          p_empresa: string
          p_id: string
          p_informe: Json
          p_lectura: Json
          p_modelo: boolean
          p_soporte: string
        }
        Returns: Json
      }
      banco_pdf_validar: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["cuentas_bancarias"]["Row"],
            Database["public"]["Tables"]["cuentas_bancarias"]["ComputedFields"]
          >
          e: Omit<
            Database["public"]["Tables"]["banco_estados"]["Row"],
            Database["public"]["Tables"]["banco_estados"]["ComputedFields"]
          >
          l: Json
        }
        Returns: undefined
      }
      banco_reintegros_conciliados: {
        Args: { p_movimientos: string[] }
        Returns: {
          movimiento: string
        }[]
      }
      banco_reps_agrupados: {
        Args: { p_movimientos: string[] }
        Returns: {
          folio: string
          movimiento: string
        }[]
      }
      banco_revisar_lote: {
        Args: { p_lote: string; p_motivo: string; p_version: string }
        Returns: Json
      }
      banco_traspaso: {
        Args: {
          accion: string
          cierre: string
          datos: Json
          ev: Omit<
            Database["public"]["Tables"]["banco_evidencias"]["Row"],
            Database["public"]["Tables"]["banco_evidencias"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      banco_version_linea: {
        Args: {
          e: Omit<
            Database["public"]["Tables"]["banco_evidencias"]["Row"],
            Database["public"]["Tables"]["banco_evidencias"]["ComputedFields"]
          >
          omitir?: string
        }
        Returns: string
      }
      banco_version_saldo: {
        Args: {
          aplicado: number
          m: Omit<
            Database["public"]["Tables"]["bbva_movimientos"]["Row"],
            Database["public"]["Tables"]["bbva_movimientos"]["ComputedFields"]
          >
        }
        Returns: string
      }
      banco_vinculos_pdf_movimiento: {
        Args: { p_movimientos: string[] }
        Returns: {
          cuenta: string
          estado: string
          linea: string
          mes: string
          movimiento: string
        }[]
      }
      broker_alta_prospecto: {
        Args: { p_broker_id: string; p_contactos: Json; p_empresa: Json }
        Returns: Json
      }
      broker_buscar_empresa: {
        Args: { p_broker_id: string; p_texto: string }
        Returns: {
          empresa_id: string
          es_mia: boolean
          etapa: string
          nombre: string
          tipo: string
        }[]
      }
      broker_mis_comisiones: {
        Args: Record<PropertyKey, never>
        Returns: {
          comision_mxn: number
          desglose: Json
          empresa: string
          estado: string
          factura: string
          fecha: string
          id: string
          organizacion: string
          pagada: boolean
          porcentaje: number
          utilidad_mxn: number
        }[]
      }
      broker_mis_comisiones_pagina: {
        Args: { p_pagina: number }
        Returns: Json
      }
      broker_mis_empresas: {
        Args: Record<PropertyKey, never>
        Returns: {
          actualizado: string
          empresa: string
          empresa_id: string
          estado_crm: string
          etapa: string
          etapa_tipo: string
          oportunidad: string
          organizacion: string
        }[]
      }
      broker_mis_empresas_pagina: { Args: { p_pagina: number }; Returns: Json }
      broker_mis_organizaciones: {
        Args: Record<PropertyKey, never>
        Returns: {
          broker_id: string
          organizacion: string
        }[]
      }
      broker_mis_solicitudes: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          empresa: string
          estado: string
          id: string
          motivo: string
          organizacion: string
          resuelto_at: string
        }[]
      }
      broker_mis_solicitudes_pagina: {
        Args: { p_pagina: number }
        Returns: Json
      }
      broker_solicitar_empresa: {
        Args: {
          p_broker_id: string
          p_empresa_id: string
          p_relacion: string
          p_rol_contacto: string
          p_tiempo_cierre: string
        }
        Returns: string
      }
      buscar_factura_proveedor_por_uuid: {
        Args: { p_uuid: string }
        Returns: Json
      }
      busqueda_global: {
        Args: { limite?: number; termino: string }
        Returns: {
          id: string
          label: string
          sublabel: string
          tipo: string
          url: string
        }[]
      }
      busqueda_global_en_org: {
        Args: { limite: number; p_org: string; termino: string }
        Returns: {
          id: string
          label: string
          sublabel: string
          tipo: string
          url: string
        }[]
      }
      buzon_localizar_duplicado: {
        Args: {
          p_columna?: string
          p_embarque_id?: string
          p_hash?: string
          p_uuid_fiscal?: string
        }
        Returns: {
          caso: string
          embarque_expediente: string
          embarque_id: string
          factura_id: string
        }[]
      }
      calc_cancelacion_vence: {
        Args: { p_solicitada: string }
        Returns: string
      }
      calcular_comision_pago: {
        Args: { p_pago_factura_id: string }
        Returns: undefined
      }
      calcular_costo_demoras: {
        Args: {
          p_dias_excedidos: number
          p_naviera_condicion_id: string
          p_tipo_contenedor_id: string
        }
        Returns: {
          desglose: Json
          moneda: string
          total: number
        }[]
      }
      calcular_demoras_embarque: {
        Args: { p_embarque_id: string }
        Returns: Json
      }
      can_admin_tenant: { Args: { _user_id: string }; Returns: boolean }
      can_manage_document_object: {
        Args: { _object_name: string }
        Returns: boolean
      }
      can_view_financials: { Args: { _user_id: string }; Returns: boolean }
      cancelar_anticipo_proveedor: {
        Args: { p_id: string; p_motivo: string }
        Returns: {
          created_at: string
          created_by: string | null
          cuenta_bancaria_id: string | null
          deleted_at: string | null
          deleted_by: string | null
          devuelto_at: string | null
          devuelto_by: string | null
          embarque_id: string | null
          estado: string
          fecha_anticipo: string
          fecha_devolucion: string | null
          id: string
          medio_devolucion: string | null
          metodo_pago: string | null
          moneda: Database["public"]["Enums"]["moneda"]
          monto: number
          monto_devuelto: number | null
          motivo_cancelacion: string | null
          motivo_devolucion: string | null
          notas: string | null
          organization_id: string
          proveedor_id: string
          referencia: string | null
          referencia_devolucion: string | null
          saldo_disponible: number
          tipo_cambio_usd: number | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "anticipos_proveedor"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      cancelar_factura_proveedor: {
        Args: { p_factura_id: string; p_motivo: string }
        Returns: undefined
      }
      cancelar_liquidacion_comision: {
        Args: { p_liquidacion_id: string; p_motivo: string }
        Returns: {
          aprobada_at: string | null
          aprobada_por: string | null
          cancelada_at: string | null
          cancelada_por: string | null
          creada_por: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          estado: string
          fecha_pago: string | null
          id: string
          metodo_pago: string | null
          motivo_cancelacion: string | null
          notas: string | null
          organization_id: string
          periodo: string
          referencia: string | null
          total_mxn: number
          updated_at: string
          vendedora_id: string
        }
        SetofOptions: {
          from: "*"
          to: "liquidaciones_comision"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      cancelar_traspaso_bancario: {
        Args: { p_motivo?: string; p_traspaso_id: string }
        Returns: undefined
      }
      capturar_factura_entrante: {
        Args: { p_documento_id: string; p_factura_id: string }
        Returns: undefined
      }
      cartera_pendiente: {
        Args: Record<PropertyKey, never>
        Returns: {
          cancellation_status: string
          cliente_id: string
          cliente_nombre: string
          dias_vencido: number
          embarque_id: string
          estado: string
          expediente: string
          factura_id: string
          fecha_emision: string
          fecha_vencimiento: string
          moneda: string
          numero: string
          pagado: number
          saldo: number
          total: number
          ultimo_contacto: string
        }[]
      }
      cartera_pendiente_total: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      catalogo_activar_en_org: {
        Args: {
          p_activo: boolean
          p_catalogo: string
          p_item: string
          p_org: string
        }
        Returns: undefined
      }
      catalogo_desactivados_en_org: {
        Args: { p_catalogo: string; p_org: string }
        Returns: string[]
      }
      cerrar_cancelacion_factura_facturapi: {
        Args: {
          p_factura_id: string
          p_motivo?: string
          p_sustituida_por_factura_id?: string
        }
        Returns: Json
      }
      cerrar_caso_refacturacion: {
        Args: { p_cancelar?: boolean; p_caso_id: string }
        Returns: undefined
      }
      cerrar_embarque: { Args: { p_embarque_id: string }; Returns: Json }
      cerrar_factura_proveedor_sin_pago: {
        Args: { p_comentario?: string; p_factura_id: string; p_motivo: string }
        Returns: string
      }
      certificar_corte_cxc: {
        Args: {
          p_evidencia: string
          p_fecha: string
          p_fingerprint: string
          p_org: string
          p_request_id: string
        }
        Returns: string
      }
      check_ratelimit: {
        Args: { p_key: string; p_max?: number; p_window_seconds?: number }
        Returns: Json
      }
      cierre_periodo_actual: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      cierre_periodo_fecha: { Args: { p_org: string }; Returns: string }
      clear_facturapi_api_key: {
        Args: { p_ambiente: string; p_org_id: string }
        Returns: undefined
      }
      cliente_requiere_autorizacion: {
        Args: { p_cliente_id: string; p_tipo: string }
        Returns: boolean
      }
      clientes_listado: {
        Args: {
          p_limit?: number
          p_offset?: number
          p_organization_id?: string
          p_search?: string
        }
        Returns: {
          ciudad: string
          contacto: string
          deuda_pendiente: number
          dias_credito: number
          email: string
          estado: string
          id: string
          limite_credito_mxn: number
          nombre: string
          rfc: string
          saldo_pendiente_mxn: number
          telefono: string
          total_cotizaciones: number
          total_count: number
          total_embarques: number
        }[]
      }
      cobranza_agregados: {
        Args: { p_cliente_id?: string; p_moneda?: string }
        Returns: Json
      }
      cobranza_conteo_por_cobrar: {
        Args: { p_organization_id: string }
        Returns: number
      }
      cobranza_conteo_vencidas: {
        Args: { p_organization_id: string }
        Returns: number
      }
      cobranza_listado: {
        Args: {
          p_cliente_id?: string
          p_estatus?: string
          p_limit?: number
          p_moneda?: string
          p_search?: string
        }
        Returns: {
          cliente_id: string
          cliente_nombre: string
          dias_vencido: number
          estado_factura: string
          estatus_cobranza: string
          expediente: string
          fecha_emision: string
          fecha_vencimiento: string
          id: string
          moneda: string
          notas_credito_aplicadas: number
          numero: string
          pagado: number
          saldo: number
          tipo_cambio: number
          total: number
        }[]
      }
      comision_embarques_de_factura: {
        Args: { p_factura_id: string }
        Returns: string[]
      }
      comisiones_sobre_devengadas: {
        Args: Record<PropertyKey, never>
        Returns: {
          comision_mxn: number
          embarque_id: string
          facturas: number
          proporcion_total: number
          utilidad_prorrateada_mxn: number
        }[]
      }
      completar_conceptos_captura_proveedor: {
        Args: { p_conceptos: Json; p_factura: string; p_org: string }
        Returns: undefined
      }
      complete_onboarding: {
        Args: {
          _direccion: string
          _moneda: string
          _organization_id: string
          _rfc: string
        }
        Returns: Json
      }
      conciliacion_habilitada: { Args: { p_org: string }; Returns: boolean }
      conciliacion_resumen: {
        Args: { p_cuenta_bancaria_id: string }
        Returns: Json
      }
      conciliar_movimiento_pago: {
        Args: { p_mov: string; p_pago: string; p_tipo: string }
        Returns: undefined
      }
      conciliar_tesoreria_proveedor: {
        Args: { p_factura_id?: string; p_proveedor_id?: string }
        Returns: Json
      }
      configurar_operaciones_mcp: {
        Args: { p_acceso: string; p_permisos?: string[]; p_revision?: string }
        Returns: Json
      }
      confirmar_perfil_fiscal_emisor: {
        Args: {
          p_ambiente: string
          p_org_id: string
          p_perfil_id: string
          p_vigente_desde?: string
        }
        Returns: Json
      }
      confirmar_vinculos_nc: {
        Args: {
          p_factura: string
          p_motivo: string
          p_nota: string
          p_revision: string
        }
        Returns: Json
      }
      consolidar_embarques_complementaria: {
        Args: {
          p_costos: Json
          p_destino: string
          p_motivo: string
          p_org: string
          p_origen: string
          p_revision: string
        }
        Returns: Json
      }
      consolidar_embarques_documental: {
        Args: {
          p_destino: string
          p_motivo: string
          p_org: string
          p_origen: string
          p_revision: string
        }
        Returns: Json
      }
      consolidar_proformas: {
        Args: {
          p_bl_master: string
          p_cliente_id: string
          p_cliente_nombre: string
          p_dias_credito: number
          p_embarque_id: string
          p_expediente: string
          p_operador: string
          p_organization_id: string
          p_proforma_ids: string[]
          p_request_id?: string
          p_tasa_iva?: number
        }
        Returns: {
          aceptada_at: string | null
          aceptada_por: string | null
          ajuste_consolidacion_aprobado_at: string | null
          ajuste_consolidacion_aprobado_por: string | null
          bl_master: string | null
          cliente_id: string
          cliente_nombre: string
          conceptos_fiscales: Json | null
          consolidada_en: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          dias_credito: number | null
          embarque_id: string | null
          embarques_ids: string[] | null
          enviada_at: string | null
          enviada_por: string | null
          es_consolidada: boolean
          estado_aprobacion: string
          estado_cliente: string
          estado_proforma: string
          estado_revision: string
          evaluacion_fiscal: Json | null
          expediente: string
          factura_id: string | null
          factura_secundaria_id: string | null
          fecha_emision: string
          fecha_facturacion: string | null
          folio_factura_externa: string | null
          id: string
          iva_mxn: number
          iva_usd: number
          motivo_rechazo: string | null
          notas: string | null
          numero: string
          operador: string | null
          organization_id: string
          origen: string | null
          proformas_origen: string[] | null
          rechazada_at: string | null
          snapshot_emision: Json | null
          subtotal_mxn: number
          subtotal_usd: number
          tasa_iva_aplicada: number
          token_expira_at: string | null
          token_publico: string | null
          total_mxn: number
          total_usd: number
          ultimo_envio_email: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "proformas"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      consultar_apertura_cxc: { Args: { p_org: string }; Returns: string }
      consultar_corte_cxc: {
        Args: { p_fecha: string; p_org: string }
        Returns: Json
      }
      convertir_a_mxn: {
        Args: {
          _moneda: string
          _monto: number
          _tc_eur: number
          _tc_usd: number
        }
        Returns: number
      }
      convertir_lead_rpc: {
        Args: {
          p_cliente_id: string
          p_crear_cliente: boolean
          p_fecha_estimada_cierre: string
          p_lead_id: string
          p_moneda: string
          p_monto_estimado: number
          p_nombre_oportunidad: string
        }
        Returns: Json
      }
      convertir_monto_dof: {
        Args: {
          p_fecha: string
          p_moneda_destino: string
          p_moneda_origen: string
          p_monto: number
        }
        Returns: number
      }
      convertir_monto_pago_a_factura: {
        Args: {
          p_moneda_fact: Database["public"]["Enums"]["moneda"]
          p_moneda_pago: Database["public"]["Enums"]["moneda"]
          p_monto: number
          p_tc_fact: number
          p_tc_pago: number
        }
        Returns: number
      }
      convertir_proformas_a_factura: {
        Args: {
          p_dias_credito?: number
          p_forma_pago: string
          p_metodo_pago: string
          p_notas?: string
          p_proforma_ids: string[]
          p_request_id?: string
          p_serie_id: string
          p_uso_cfdi: string
        }
        Returns: {
          acuse_cancelacion_fecha: string | null
          acuse_cancelacion_status: string | null
          acuse_cancelacion_xml: string | null
          ambiente: Database["public"]["Enums"]["ambiente_facturapi"] | null
          cancelacion_motivo: string | null
          cancelacion_solicitada_en: string | null
          cancelacion_vence_en: string | null
          cancelado_en: string | null
          cancellation_status: string | null
          cliente_id: string
          cliente_nombre: string
          cotizacion_id: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          dias_credito: number | null
          embarque_id: string | null
          enviada_cliente_at: string | null
          estado: Database["public"]["Enums"]["estado_factura"]
          evaluacion_fiscal: Json | null
          expediente: string
          factura_pdf_url: string | null
          factura_xml_backup_path: string | null
          factura_xml_url: string | null
          facturapi_claim_at: string | null
          facturapi_id: string | null
          facturapi_pendiente_at: string | null
          facturapi_pendiente_id: string | null
          fecha_emision: string
          fecha_vencimiento: string
          folio_fiscal: number | null
          forma_pago: string | null
          id: string
          iva: number
          metodo_pago: string | null
          moneda: Database["public"]["Enums"]["moneda"]
          notas: string | null
          numero: string
          organization_id: string
          origen: Database["public"]["Enums"]["origen_factura"]
          proforma_id: string | null
          reconciliacion_checked_at: string | null
          referencia_bl: string | null
          ret_isr: number
          ret_iva: number
          rfc_cliente: string | null
          serie: string | null
          serie_id: string | null
          snapshot_emision: Json | null
          subtotal: number
          sustituida_por: string | null
          sustituye_a: string | null
          timbrado_en: string | null
          timbrado_por: string | null
          tipo_cambio: number | null
          total: number
          updated_at: string
          uso_cfdi: string | null
          uuid_estatus_sat: string | null
          uuid_fiscal: string | null
          uuid_verificado: boolean
          uuid_verificado_fecha: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "facturas"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      convertir_proformas_a_factura_check_embarque_vivo: {
        Args: { p_proforma_ids: string[] }
        Returns: undefined
      }
      convertir_prospecto_a_cliente_rpc: {
        Args: { p_cliente: Json; p_cotizacion_id: string }
        Returns: Json
      }
      costeo_tarifa_estado_actual: {
        Args: { p_estado: string; p_vigente_hasta: string }
        Returns: string
      }
      cotizacion_avisar_handover_programado: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      cotizacion_estado_handover_programado: {
        Args: { p_cotizacion_id: string }
        Returns: {
          inicio: string
          pendiente: boolean
        }[]
      }
      cotizacion_pasar_a_handover: {
        Args: { p_cotizacion_id: string }
        Returns: undefined
      }
      cotizacion_programar_handover: {
        Args: { p_cotizacion_id: string; p_fecha: string }
        Returns: undefined
      }
      cotizacion_programar_handover_revisado: {
        Args: {
          p_cotizacion_id: string
          p_fecha: string
          p_fecha_esperada?: string
        }
        Returns: undefined
      }
      cotizacion_tc_embarque: {
        Args: { p_id: string; p_tc?: number }
        Returns: boolean
      }
      cotizacion_tiene_costos: {
        Args: { p_cotizacion_id: string }
        Returns: boolean
      }
      cotizacion_totales_conceptos: {
        Args: { p_conceptos: Json }
        Returns: {
          iva_mxn: number
          iva_usd: number
          subtotal_mxn: number
          subtotal_usd: number
          total_mxn: number
          total_usd: number
        }[]
      }
      cotizaciones_listado: {
        Args: {
          p_cliente_id?: string
          p_estado?: string
          p_fecha_desde?: string
          p_fecha_hasta?: string
          p_limit?: number
          p_modo?: string
          p_offset?: number
          p_organization_id?: string
          p_search?: string
        }
        Returns: {
          cliente_id: string
          cliente_nombre: string
          created_at: string
          descripcion_mercancia: string
          destino: string
          embarques_vinculados: number
          estado: Database["public"]["Enums"]["estado_cotizacion"]
          fecha_vigencia: string
          folio: string
          id: string
          modo: Database["public"]["Enums"]["modo_transporte"]
          moneda: Database["public"]["Enums"]["moneda"]
          origen: string
          subtotal: number
          total_count: number
        }[]
      }
      crear_agente_provisional: {
        Args: {
          p_contacto?: string
          p_email?: string
          p_nombre: string
          p_pais?: string
        }
        Returns: string
      }
      crear_ajustes_factura_proveedor_rpc: {
        Args: { p_ajustes: Json; p_factura_id: string }
        Returns: Json
      }
      crear_clientes: {
        Args: { p_clientes: Json }
        Returns: {
          ciudad: string
          codigo_postal: string | null
          contacto: string
          coordinador_logistico_id: string | null
          cp: string
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          dias_credito: number | null
          direccion: string
          email: string
          email_cc_default: string[] | null
          email_destinatarios_default: string[] | null
          estado: string
          forma_pago_default: string | null
          id: string
          limite_credito_mxn: number | null
          metodo_pago_default: string | null
          nombre: string
          organization_id: string
          regimen_fiscal: string | null
          requiere_autorizacion_cotizacion: boolean
          requiere_autorizacion_proforma: boolean
          rfc: string
          sin_comision: boolean
          telefono: string
          tipo_cliente: string
          updated_at: string
          uso_cfdi_default: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "clientes"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      crear_concepto_costo_y_vincular_atomico: {
        Args: {
          p_client_request_id?: string
          p_concepto: string
          p_embarque_id: string
          p_factura_id: string
          p_fecha_emision: string
          p_folio: string
          p_moneda: string
          p_monto: number
          p_proveedor_id: string
          p_proveedor_nombre: string
        }
        Returns: Json
      }
      crear_embarque_borrador_core: {
        Args: { p_cotizacion_id: string }
        Returns: string
      }
      crear_embarque_borrador_desde_cotizacion: {
        Args: {
          p_cotizacion_id: string
          p_decision?: string
          p_delta_jsonb?: Json
          p_tarifa_id_aplicada?: string
        }
        Returns: string
      }
      crear_embarque_completo: {
        Args: {
          p_conceptos_costo?: Json
          p_conceptos_venta?: Json
          p_contenedores?: Json
          p_documentos?: Json
          p_embarque: Json
          p_request_id?: string
        }
        Returns: Json
      }
      crear_factura_manual_idempotente: {
        Args: { p_conceptos: Json; p_factura: Json; p_request_id: string }
        Returns: string
      }
      crear_factura_proveedor_vinculada_rpc: {
        Args: { p_factura: Json; p_lineas: Json }
        Returns: {
          aprobacion_heredada: boolean
          aprobada_at: string | null
          aprobada_por: string | null
          archivo_pdf_url: string | null
          archivo_xml_url: string | null
          cancelada_por: string | null
          categoria_presupuesto_id: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          dias_credito: number
          embarque_id: string | null
          estado: Database["public"]["Enums"]["estado_proveedor_factura"]
          estado_aprobacion: Database["public"]["Enums"]["estado_aprobacion_factura_proveedor"]
          estado_captura: string
          fecha_cancelacion: string | null
          fecha_emision: string
          fecha_programada_pago: string | null
          fecha_vencimiento: string | null
          folio_interno: string
          folio_proveedor: string
          id: string
          ieps: number
          iva: number
          justificacion_sin_vinculo: string | null
          moneda: Database["public"]["Enums"]["moneda"]
          motivo_cancelacion: string | null
          motivo_rechazo: string | null
          notas: string
          organization_id: string
          origen_carga: string
          proveedor_id: string
          proveedor_nombre: string
          retenciones: number
          rfc_proveedor: string | null
          subtotal: number
          tipo_cambio_usd: number
          total: number
          updated_at: string
          uuid_estatus_sat: string | null
          uuid_fiscal: string | null
          uuid_verificado: boolean | null
          uuid_verificado_fecha: string | null
        }
        SetofOptions: {
          from: "*"
          to: "proveedor_facturas"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      crear_proforma_atomica: {
        Args: {
          p_bl_master: string
          p_cliente_id: string
          p_cliente_nombre: string
          p_concepto_ids: string[]
          p_dias_credito: number
          p_embarque_id: string
          p_expediente: string
          p_iva_mxn: number
          p_iva_overrides?: Json
          p_iva_usd: number
          p_notas: string
          p_operador: string
          p_organization_id: string
          p_subtotal_mxn: number
          p_subtotal_usd: number
          p_tasa_iva: number
          p_total_mxn: number
          p_total_usd: number
        }
        Returns: {
          aceptada_at: string | null
          aceptada_por: string | null
          ajuste_consolidacion_aprobado_at: string | null
          ajuste_consolidacion_aprobado_por: string | null
          bl_master: string | null
          cliente_id: string
          cliente_nombre: string
          conceptos_fiscales: Json | null
          consolidada_en: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          dias_credito: number | null
          embarque_id: string | null
          embarques_ids: string[] | null
          enviada_at: string | null
          enviada_por: string | null
          es_consolidada: boolean
          estado_aprobacion: string
          estado_cliente: string
          estado_proforma: string
          estado_revision: string
          evaluacion_fiscal: Json | null
          expediente: string
          factura_id: string | null
          factura_secundaria_id: string | null
          fecha_emision: string
          fecha_facturacion: string | null
          folio_factura_externa: string | null
          id: string
          iva_mxn: number
          iva_usd: number
          motivo_rechazo: string | null
          notas: string | null
          numero: string
          operador: string | null
          organization_id: string
          origen: string | null
          proformas_origen: string[] | null
          rechazada_at: string | null
          snapshot_emision: Json | null
          subtotal_mxn: number
          subtotal_usd: number
          tasa_iva_aplicada: number
          token_expira_at: string | null
          token_publico: string | null
          total_mxn: number
          total_usd: number
          ultimo_envio_email: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "proformas"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      crear_tarifa_con_recargos_rpc: {
        Args: { p_organization_id: string; p_recargos: Json; p_tarifa: Json }
        Returns: {
          aerolinea: string | null
          aeropuerto_destino: string | null
          aeropuerto_origen: string | null
          agente_id: string
          almacenaje_periodicidad: string | null
          almacenaje_unidad_cobro: string | null
          aprobada_en: string | null
          aprobada_por: string | null
          carta_garantia: boolean | null
          creado_por: string | null
          created_at: string
          destino_ciudad: string | null
          destino_cp: string | null
          dias_libres_almacenaje_lcl: number | null
          dias_libres_demoras: number
          escalas: string[] | null
          estado: string
          estado_aprobacion: string
          flete_base: number
          frecuencia_override: string | null
          id: string
          minimo: number | null
          modo: string
          moneda: string
          motivo_rechazo: string | null
          naviera_id: string | null
          notas: string | null
          organization_id: string
          origen_ciudad: string | null
          origen_cp: string | null
          proveedor_id: string | null
          reemplazada_por: string | null
          ruta_id: string | null
          solicitud_pricing_id: string | null
          submodalidad: string | null
          tipo_contenedor_id: string | null
          tipo_unidad: string | null
          transit_time_dias: number | null
          unidad_flete: string | null
          updated_at: string
          vigente_desde: string
          vigente_hasta: string
        }
        SetofOptions: {
          from: "*"
          to: "costeo_tarifas"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      credito_en_uso_mxn: { Args: { p_cliente_id: string }; Returns: number }
      crm_aplicar_tarifa_tarifario: {
        Args: { p_solicitud_id: string; p_tarifa_id: string }
        Returns: Json
      }
      crm_aprobar_liquidacion_broker: {
        Args: { p_id: string }
        Returns: undefined
      }
      crm_autorizar_margen: {
        Args: { _margen_pct: number; _oportunidad_id: string }
        Returns: undefined
      }
      crm_avance_actividad: {
        Args: { p_desde: string; p_hasta: string }
        Returns: {
          contactos: number
          contactos_efectivos: number
          cotizaciones: number
          reuniones_calificadas: number
          vendedor_email: string
        }[]
      }
      crm_backfill_cotizaciones_sin_oportunidad: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      crm_broker_resolver_solicitud: {
        Args: { p_autorizar: boolean; p_id: string; p_motivo?: string }
        Returns: undefined
      }
      crm_broker_set_porcentajes: {
        Args: { p_broker_id: string; p_broker_pct: number; p_kam_pct: number }
        Returns: undefined
      }
      crm_broker_solicitudes_pendientes: {
        Args: Record<PropertyKey, never>
        Returns: {
          broker: string
          created_at: string
          empresa: string
          empresa_id: string
          id: string
          relacion: string
          rol_contacto: string
          tiempo_cierre: string
        }[]
      }
      crm_brokers_comisiones_resumen: {
        Args: Record<PropertyKey, never>
        Returns: {
          broker: string
          broker_id: string
          devengado_mxn: number
          liquidado_pendiente_mxn: number
          pagado_mxn: number
        }[]
      }
      crm_brokers_liquidaciones_revision: {
        Args: { p_org: string }
        Returns: {
          aprobada: boolean
          broker: string
          broker_id: string
          estado: string
          id: string
          periodo: string
          recuperar_mxn: number
          revision: boolean
          total_mxn: number
        }[]
      }
      crm_brokers_recalcular_comisiones: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      crm_calificar_prospecto: { Args: { p_lead_id: string }; Returns: Json }
      crm_cancelar_solicitud_pricing: {
        Args: { p_id: string }
        Returns: undefined
      }
      crm_crear_oportunidad_con_empresa: {
        Args: { p_datos: Json; p_empresa_id: string }
        Returns: Json
      }
      crm_criterios_avance: {
        Args: { p_oportunidad_ids: string[] }
        Returns: {
          cumplidos: number
          etapa_id: string
          obligatorios_pendientes: number
          oportunidad_id: string
          total: number
        }[]
      }
      crm_embudo_conversion: {
        Args: { p_desde: string; p_hasta: string }
        Returns: {
          conversion_desde_anterior: number
          entradas: number
          etapa_id: string
          etapa_nombre: string
          oportunidades: number
          orden: number
          ponderado: number
          probabilidad_default: number
          valor: number
        }[]
      }
      crm_empresa_pasar_a_prospecto: {
        Args: { p_empresa_id: string }
        Returns: Json
      }
      crm_enviar_solicitud_pricing: { Args: { p_id: string }; Returns: Json }
      crm_generar_liquidacion_broker: {
        Args: { p_broker_id: string; p_periodo: string }
        Returns: string
      }
      crm_higiene_oportunidades: {
        Args: Record<PropertyKey, never>
        Returns: {
          actividad_vencida: boolean
          cliente_nombre: string
          dias_sin_movimiento: number
          estado_higiene: string
          etapa_id: string
          etapa_nombre: string
          fecha_estimada_cierre: string
          id: string
          moneda: string
          monto_estimado: number
          nombre: string
          probabilidad: number
          proxima_actividad_at: string
          registro_completo: boolean
          sla_dias: number
          ultimo_movimiento_at: string
          vendedor_email: string
        }[]
      }
      crm_higiene_pipeline: {
        Args: Record<PropertyKey, never>
        Returns: {
          abiertas: number
          higiene_pct: number
          pipeline_bruto: number
          pipeline_ponderado: number
          registros_completos: number
          seguimiento_oportuno_pct: number
          sin_actividad_programada: number
          tc_estimado: boolean
          tc_fecha: string
          vencidas: number
        }[]
      }
      crm_intercambiar_orden_etapas: {
        Args: { p_etapa_a: string; p_etapa_b: string }
        Returns: undefined
      }
      crm_leads_buscar_duplicados: {
        Args: { p_claves: Json }
        Returns: {
          contacto: string
          email: string
          email_norm: string
          empresa: string
          empresa_norm: string
          estado: Database["public"]["Enums"]["crm_lead_estado"]
          id: string
          telefono: string
          telefono_norm: string
        }[]
      }
      crm_oportunidad_vendedor_externo: {
        Args: { p_oportunidad_id: string }
        Returns: string
      }
      crm_pagar_liquidacion_broker: {
        Args: { p_fecha: string; p_id: string; p_referencia: string }
        Returns: undefined
      }
      crm_pricing_ampliar_plazo: {
        Args: { p_horas: number; p_id: string; p_motivo: string }
        Returns: Json
      }
      crm_pricing_avisos_sla: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      crm_pricing_cambiar_complejidad: {
        Args: { p_complejidad: string; p_id: string; p_motivo: string }
        Returns: Json
      }
      crm_pricing_cambiar_estado: {
        Args: { p_accion: string; p_id: string; p_motivo?: string }
        Returns: Json
      }
      crm_pricing_costo_vs_real: {
        Args: { p_solicitud_ids: string[] }
        Returns: {
          costo_cotizado: number
          costo_real: number
          cotizacion_folio: string
          cotizacion_id: string
          embarque_id: string
          expediente: string
          facturas: number
          moneda: string
          solicitud_id: string
        }[]
      }
      crm_pricing_marcar_perdida: {
        Args: { p_id: string; p_motivo_id: string; p_nota: string }
        Returns: Json
      }
      crm_pricing_recotizar: {
        Args: { p_id: string; p_motivo: string }
        Returns: Json
      }
      crm_pricing_set_modos_ejecutivo: {
        Args: { p_modos: string[]; p_user_id: string }
        Returns: undefined
      }
      crm_propagar_conversion_cliente: {
        Args: {
          p_cliente_id: string
          p_cliente_nombre: string
          p_oportunidad_id: string
        }
        Returns: Json
      }
      crm_puntaje_detalle: {
        Args: { p_id: string; p_objeto: string }
        Returns: Json
      }
      crm_puntajes: {
        Args: { p_ids: string[]; p_objeto: string }
        Returns: {
          id: string
          letra: string
          puntaje: number
        }[]
      }
      crm_reporte_datos: {
        Args: { p_reporte_id: string }
        Returns: {
          etiqueta: string
          valor: number
        }[]
      }
      crm_responder_solicitud_pricing: { Args: { p_id: string }; Returns: Json }
      crm_tomar_lead: { Args: { p_lead_id: string }; Returns: Json }
      crm_usuarios_org: {
        Args: Record<PropertyKey, never>
        Returns: {
          nombre: string
          role: string
          user_id: string
        }[]
      }
      crm_vincular_cotizacion: {
        Args: {
          p_cotizacion_id: string
          p_lead_id?: string
          p_oportunidad_id?: string
          p_prospecto?: Json
        }
        Returns: Json
      }
      crm_vincular_cotizacion_cliente_pricing: {
        Args: {
          p_cotizacion_id: string
          p_oportunidad_id: string
          p_solicitud_id: string
          p_tarifa_id: string
        }
        Returns: Json
      }
      cron_try_lock: {
        Args: { p_key: string; p_owner?: string; p_ttl_seconds?: number }
        Returns: boolean
      }
      cron_unlock: { Args: { p_key: string }; Returns: undefined }
      current_agente_id: { Args: Record<PropertyKey, never>; Returns: string }
      current_agente_org: { Args: Record<PropertyKey, never>; Returns: string }
      current_agente_proveedor_id: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      current_user_client_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      current_user_org_id: { Args: Record<PropertyKey, never>; Returns: string }
      cxc_aging_clientes: {
        Args: { p_fecha?: string; p_org?: string }
        Returns: {
          cliente_id: string
          cliente_nombre: string
          d_1_30: number
          d_31_60: number
          d_61_90: number
          mas_90: number
          moneda: string
          num_facturas: number
          saldo_total: number
          vigente: number
        }[]
      }
      cxp_aging_proveedores: {
        Args: { p_fecha?: string; p_org?: string }
        Returns: {
          d_1_30: number
          d_31_60: number
          d_61_90: number
          mas_90: number
          moneda: string
          num_facturas: number
          proveedor_id: string
          proveedor_nombre: string
          saldo_total: number
          vigente: number
        }[]
      }
      cxp_alertas_vencimiento: {
        Args: { p_dias?: number }
        Returns: {
          dias_a_vencer: number | null
          estado: string | null
          fecha_vencimiento: string | null
          folio_interno: string | null
          folio_proveedor: string | null
          moneda: Database["public"]["Enums"]["moneda"] | null
          organization_id: string | null
          proveedor_factura_id: string | null
          proveedor_id: string | null
          proveedor_nombre: string | null
          saldo: number | null
        }[]
        SetofOptions: {
          from: "*"
          to: "cxp_alertas_vencimiento"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      cxp_pendientes_aprobacion_count: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      cxp_por_capturar: {
        Args: Record<PropertyKey, never>
        Returns: {
          cliente_nombre: string
          dias_desde_ultima_factura: number
          embarque_id: string
          expediente: string
          facturado_mxn: number
          facturado_usd: number
          facturas_capturadas: number
          presupuestado_mxn: number
          presupuestado_usd: number
          ultima_factura_fecha: string
        }[]
      }
      cxp_por_pagar: {
        Args: Record<PropertyKey, never>
        Returns: {
          dias_para_vencer: number
          embarque_id: string
          estado_captura: string
          expediente: string
          factura_id: string
          fecha_emision: string
          fecha_programada_pago: string
          fecha_vencimiento: string
          folio_proveedor: string
          moneda: string
          pagado: number
          proveedor_id: string
          proveedor_nombre: string
          proveedor_origen: string
          saldo: number
          tipo_cambio_usd: number
          total: number
        }[]
      }
      cxp_por_pagar_count: { Args: Record<PropertyKey, never>; Returns: number }
      cxp_umbral_sin_vinculo: { Args: { p_org: string }; Returns: number }
      cxp_umbral_sin_vinculo_actual: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      dashboard_details: { Args: Record<PropertyKey, never>; Returns: Json }
      dashboard_details_datos: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      dashboard_facturacion_kpis: {
        Args: { p_fallback_usd?: number; p_meses?: number }
        Returns: Json
      }
      dashboard_stats: { Args: Record<PropertyKey, never>; Returns: Json }
      dashboard_summary: { Args: Record<PropertyKey, never>; Returns: Json }
      dashboard_summary_datos: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      default_user_org_id: { Args: Record<PropertyKey, never>; Returns: string }
      detectar_alertas_app_logs: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      devolver_anticipo_proveedor: {
        Args: {
          p_cuenta_bancaria_id: string
          p_fecha: string
          p_id: string
          p_medio?: string
          p_monto: number
          p_motivo?: string
          p_referencia?: string
        }
        Returns: {
          created_at: string
          created_by: string | null
          cuenta_bancaria_id: string | null
          deleted_at: string | null
          deleted_by: string | null
          devuelto_at: string | null
          devuelto_by: string | null
          embarque_id: string | null
          estado: string
          fecha_anticipo: string
          fecha_devolucion: string | null
          id: string
          medio_devolucion: string | null
          metodo_pago: string | null
          moneda: Database["public"]["Enums"]["moneda"]
          monto: number
          monto_devuelto: number | null
          motivo_cancelacion: string | null
          motivo_devolucion: string | null
          notas: string | null
          organization_id: string
          proveedor_id: string
          referencia: string | null
          referencia_devolucion: string | null
          saldo_disponible: number
          tipo_cambio_usd: number | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "anticipos_proveedor"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      diagnosticar_baja_embarque: {
        Args: { p_embarque_id: string }
        Returns: Json
      }
      direccion_totales: { Args: { p_desde: string }; Returns: Json }
      dof_dias_habiles_entre: {
        Args: { _desde: string; _hasta: string }
        Returns: number
      }
      duplicar_cotizacion: { Args: { p_id: string }; Returns: string }
      duplicar_embarque_completo: {
        Args: {
          p_copias: Json
          p_embarque_origen_id: string
          p_request_id?: string
        }
        Returns: Json
      }
      duplicar_factura_para_refacturacion: {
        Args: { p_caso_id: string }
        Returns: string
      }
      duplicar_factura_para_sustitucion: {
        Args: { p_factura_id: string }
        Returns: string
      }
      eerr_resumen_anual: {
        Args: { p_fuente?: string; p_year: number }
        Returns: {
          costos_mxn: number
          excluidos_sin_tc: number
          ingresos_mxn: number
          mes: number
        }[]
      }
      ejecutar_pago_programado: {
        Args: {
          p_cuenta_bancaria_id: string
          p_factura_id: string
          p_fecha: string
          p_metodo_pago?: string
          p_monto: number
          p_referencia?: string
          p_request_id?: string
          p_tipo_cambio?: number
        }
        Returns: Json
      }
      ejecutar_pago_programado_revisado: {
        Args: {
          p_cuenta_bancaria_id: string
          p_factura_id: string
          p_fecha: string
          p_metodo_pago: string
          p_moneda_esperada: string
          p_monto: number
          p_referencia: string
          p_request_id: string
          p_tipo_cambio: number
        }
        Returns: Json
      }
      eliminar_demoras_auto: { Args: { p_embarque_id: string }; Returns: Json }
      eliminar_embarque_completo: {
        Args: { p_embarque_id: string }
        Returns: undefined
      }
      eliminar_factura_borrador: {
        Args: { p_factura_id: string }
        Returns: undefined
      }
      eliminar_organizacion_vacia: {
        Args: { p_org_id: string }
        Returns: undefined
      }
      eliminar_pago_cliente: {
        Args: { _motivo?: string; _pago_id: string }
        Returns: Json
      }
      eliminar_pago_proveedor: {
        Args: { _motivo?: string; _pago_id: string }
        Returns: Json
      }
      eliminar_proforma_rpc: { Args: { p_proforma_id: string }; Returns: Json }
      email_queue_dispatch: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      email_send_log_touch: {
        Args: {
          p_error?: string
          p_message_id: string
          p_recipient: string
          p_status: string
          p_template: string
        }
        Returns: undefined
      }
      embarque_admin_pendientes_resumen: {
        Args: { p_embarque_id: string }
        Returns: Json
      }
      embarque_consolidacion: {
        Args: { p_embarque: string; p_org: string }
        Returns: Json
      }
      embarque_docs_faltantes: {
        Args: { p_embarque_id: string; p_estado_destino: string }
        Returns: string[]
      }
      embarque_estado_financiero: {
        Args: { _embarque_id: string }
        Returns: Json
      }
      embarque_margen_servicio: {
        Args: { p_mes: string; p_org: string; p_pagina?: number }
        Returns: Json
      }
      embarque_operativo_completo: {
        Args: { p_embarque_id: string }
        Returns: boolean
      }
      embarque_terminacion: {
        Args: { p_datos?: Json; p_embarque: string; p_org: string }
        Returns: Json
      }
      embarques_admin_pendientes_count: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      embarques_alertas_conteos: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      embarques_alertas_ids: {
        Args: Record<PropertyKey, never>
        Returns: {
          embarque_id: string
          tipo: string
        }[]
      }
      embarques_internos_src: {
        Args: Record<PropertyKey, never>
        Returns: {
          cerrado_snapshot: Json
          created_by_email: string
          id: string
          organization_id: string
          reabierto_motivo: string
          tarifa_delta_jsonb: Json
        }[]
      }
      embarques_list_extras: {
        Args: { p_ids: string[] }
        Returns: {
          costos_pagados: number
          costos_total: number
          docs_pendientes: number
          docs_total: number
          embarque_id: string
        }[]
      }
      embarques_listado: {
        Args: {
          p_cliente_id?: string
          p_fecha_desde?: string
          p_fecha_hasta?: string
          p_limit?: number
          p_modo?: string
          p_offset?: number
          p_operador?: string
          p_organization_id?: string
          p_proforma?: string
          p_search?: string
          p_sort_by?: string
          p_sort_dir?: string
        }
        Returns: {
          aeropuerto_destino: string
          aeropuerto_origen: string
          bl_master: string
          ciudad_destino: string
          ciudad_origen: string
          cliente_id: string
          cliente_nombre: string
          contenedor: string
          costos_pagados: number
          costos_total: number
          created_at: string
          descripcion_mercancia: string
          docs_pendientes: number
          docs_total: number
          estado: Database["public"]["Enums"]["estado_embarque"]
          eta: string
          etd: string
          expediente: string
          id: string
          modo: Database["public"]["Enums"]["modo_transporte"]
          operador: string
          puerto_destino: string
          puerto_origen: string
          tiene_proforma: boolean
          tipo: Database["public"]["Enums"]["tipo_operacion"]
          tipo_cambio_eur: number
          tipo_cambio_usd: number
          tipo_carga: string
          tipo_contenedor: string
          total_count: number
        }[]
      }
      embarques_listado_pagina: {
        Args: {
          p_agrupar?: boolean
          p_alerta?: string
          p_cliente_id?: string
          p_estado?: string
          p_fecha_desde?: string
          p_fecha_hasta?: string
          p_limit?: number
          p_modo?: string
          p_offset?: number
          p_operador?: string
          p_organization_id?: string
          p_proforma?: string
          p_search?: string
          p_sort_by?: string
          p_sort_dir?: string
        }
        Returns: Json
      }
      enforce_cotizacion_vigente: {
        Args: { p_cotizacion_id: string }
        Returns: undefined
      }
      enforce_revalidacion_sin_cambios: {
        Args: { p_cotizacion_id: string }
        Returns: undefined
      }
      enmascarar_costos_jsonb: { Args: { p_in: Json }; Returns: Json }
      ensure_demo_membership: { Args: { _user_id: string }; Returns: undefined }
      entregar_embarque_con_fecha: {
        Args: {
          p_descripcion_evento: string
          p_embarque: string
          p_fecha: string
          p_request_id: string
          p_tipo_evento: string
        }
        Returns: Json
      }
      es_admin_catalogo: { Args: { _uid: string }; Returns: boolean }
      es_escritor_financiero: { Args: { _uid: string }; Returns: boolean }
      estado_bandeja_pricing: {
        Args: {
          "": Database["public"]["Tables"]["crm_solicitudes_pricing"]["Row"]
        }
        Returns: {
          error: true
        } & "the function public.estado_bandeja_pricing with parameter or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache"
      }
      estado_cuenta_agregados: {
        Args: { p_cliente_ids: string[]; p_desde?: string; p_hasta?: string }
        Returns: Json
      }
      estado_cuenta_bancario: {
        Args: { p_cuenta_bancaria_id: string; p_desde: string; p_hasta: string }
        Returns: Json
      }
      evaluar_documento_isr_resico: {
        Args: {
          p_cliente_id: string
          p_conceptos: Json
          p_cotizacion_id?: string
          p_embarque_id?: string
          p_org_id: string
        }
        Returns: Json
      }
      evaluar_isr_resico: {
        Args: {
          p_ambiente: string
          p_cantidad: number
          p_cliente_id: string
          p_org_id: string
          p_precio_unitario: number
          p_tipo_iva: string
        }
        Returns: Json
      }
      expirar_cotizaciones_job: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      facturacion_por_emitir: {
        Args: Record<PropertyKey, never>
        Returns: {
          cliente_id: string
          cliente_nombre: string
          dias_desde_emision: number
          embarque_id: string
          expediente: string
          numero_proforma: string
          proforma_id: string
          total: number
        }[]
      }
      facturas_cartera_cliente: {
        Args: { p_cliente_id: string; p_desde?: string; p_hasta?: string }
        Returns: {
          cliente_id: string
          cliente_nombre: string
          estado: string
          fecha_emision: string
          fecha_vencimiento: string
          folio: string
          id: string
          moneda: string
          numero: string
          organization_id: string
          saldo: number
          serie: string
          total: number
        }[]
      }
      facturas_clientes_listado: {
        Args: { p_organization_id?: string }
        Returns: Json
      }
      facturas_listado: {
        Args: {
          p_estado?: string
          p_fecha_desde?: string
          p_fecha_hasta?: string
          p_limit?: number
          p_offset?: number
          p_organization_id?: string
          p_search?: string
        }
        Returns: {
          acuse_cancelacion_status: string
          ambiente: Database["public"]["Enums"]["ambiente_facturapi"]
          cancellation_status: string
          cliente_nombre: string
          enviada_cliente_at: string
          estado: Database["public"]["Enums"]["estado_factura"]
          expediente: string
          factura_pdf_url: string
          factura_xml_url: string
          fecha_emision: string
          fecha_vencimiento: string
          id: string
          moneda: Database["public"]["Enums"]["moneda"]
          numero: string
          proforma_id: string
          proforma_numero: string
          total: number
          total_count: number
        }[]
      }
      facturas_listado_pagina: {
        Args: {
          p_cliente_nombre?: string
          p_estado?: string
          p_fecha_desde?: string
          p_fecha_hasta?: string
          p_limit?: number
          p_offset?: number
          p_organization_id?: string
          p_search?: string
        }
        Returns: Json
      }
      fecha_negocio_mx: { Args: Record<PropertyKey, never>; Returns: string }
      finalizar_evento_facturapi_webhook: {
        Args: {
          p_accion?: string
          p_claim?: string
          p_documento_id?: string
          p_evento_id: string
          p_motivo?: string
          p_patch?: Json
          p_resultado: string
          p_tabla?: string
          p_token: string
          p_version?: string
        }
        Returns: Json
      }
      finalizar_proforma_email: {
        Args: { p_intento: string; p_reserva: string; p_usuario_id: string }
        Returns: Json
      }
      fn_admin_org_activity: {
        Args: Record<PropertyKey, never>
        Returns: {
          cotizaciones: number
          embarques: number
          id: string
          nombre: string
        }[]
      }
      fn_admin_org_config: {
        Args: { p_org: string }
        Returns: {
          categoria: string
          clave: string
          created_at: string
          descripcion: string
          id: string
          organization_id: string
          updated_at: string
          valor: NonNullable<Json>
        }[]
        SetofOptions: {
          from: "*"
          to: "configuracion"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      fn_admin_org_counts: {
        Args: { _org: string }
        Returns: {
          clientes: number
          cotizaciones: number
          embarques: number
          miembros: number
        }[]
      }
      fn_admin_platform_stats: {
        Args: Record<PropertyKey, never>
        Returns: {
          total_cotizaciones: number
          total_embarques: number
          total_orgs: number
          total_users: number
        }[]
      }
      forzar_cierre_embarque: {
        Args: { p_confirmacion: string; p_embarque_id: string }
        Returns: Json
      }
      fx_traspaso: { Args: { p_accion: string; p_datos: Json }; Returns: Json }
      generar_expediente: { Args: { tipo_op: string }; Returns: string }
      generar_liquidacion_comision: {
        Args: {
          p_organization_id: string
          p_periodo: string
          p_request_id?: string
          p_vendedora_id: string
        }
        Returns: string
      }
      generar_numero_proforma: { Args: { p_org_id: string }; Returns: string }
      generar_token_proforma: {
        Args: { p_dias_vigencia?: number; p_proforma_id: string }
        Returns: Json
      }
      get_agente_rutas: {
        Args: Record<PropertyKey, never>
        Returns: {
          activa: boolean
          id: string
          organization_id: string
          puerto_destino_id: string
          puerto_destino_nombre: string
          puerto_origen_id: string
          puerto_origen_nombre: string
        }[]
      }
      get_agente_rutas_v2: {
        Args: Record<PropertyKey, never>
        Returns: {
          activa: boolean
          id: string
          organization_id: string
          puerto_destino_code: string
          puerto_destino_country: string
          puerto_destino_id: string
          puerto_destino_nombre: string
          puerto_origen_code: string
          puerto_origen_country: string
          puerto_origen_id: string
          puerto_origen_nombre: string
        }[]
      }
      get_current_agente_context: {
        Args: Record<PropertyKey, never>
        Returns: {
          agente_id: string
          agente_nombre: string
          organizacion_nombre: string
          organization_id: string
          proveedor_id: string
        }[]
      }
      get_current_agente_org_nombre: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      get_embarque_full: { Args: { p_embarque_id: string }; Returns: Json }
      get_exposicion_credito_cliente: {
        Args: { p_cliente_id: string }
        Returns: {
          cliente_id: string
          dias_credito: number
          disponible_mxn: number
          en_uso_mxn: number
          excedido: boolean
          facturas_vivas: number
          limite_mxn: number
          organization_id: string
        }[]
      }
      get_facturapi_api_key_internal: {
        Args: { p_ambiente: string; p_org_id: string }
        Returns: string
      }
      get_operadores_para_cotizacion: {
        Args: { p_cotizacion_id: string }
        Returns: {
          email: string
          user_id: string
        }[]
      }
      get_top_tarifas: {
        Args: {
          p_fecha?: string
          p_organization_id?: string
          p_puerto_destino_id: string
          p_puerto_origen_id: string
          p_tipo_contenedor_id: string
        }
        Returns: {
          agente_id: string | null
          agente_nombre: string | null
          agente_proveedor_id: string | null
          agente_proveedor_nombre: string | null
          dias_credito: number | null
          dias_libres_almacenaje_lcl: number | null
          dias_libres_demoras: number | null
          estado: string | null
          flete_base: number | null
          frecuencia_resuelta: string | null
          id: string | null
          moneda: string | null
          naviera_carta_garantia_activa: boolean | null
          naviera_carta_garantia_vigente_hasta: string | null
          naviera_condicion_id: string | null
          naviera_demora_desde_dia: number | null
          naviera_demora_dia_6: number | null
          naviera_demora_hasta_dia: number | null
          naviera_demora_moneda: string | null
          naviera_dias_libres_default: number | null
          naviera_frecuencia: string | null
          naviera_id: string | null
          naviera_nombre: string | null
          naviera_tiene_carta_garantia: boolean | null
          organization_id: string | null
          puerto_destino_code: string | null
          puerto_destino_country: string | null
          puerto_destino_id: string | null
          puerto_destino_nombre: string | null
          puerto_origen_code: string | null
          puerto_origen_country: string | null
          puerto_origen_id: string | null
          puerto_origen_nombre: string | null
          recargos_total: number | null
          ruta_id: string | null
          tarifa_frecuencia_override: string | null
          tipo_contenedor_id: string | null
          tipo_contenedor_nombre: string | null
          total_comparable: number | null
          transit_time_dias: number | null
          vigente_desde: string | null
          vigente_hasta: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "costeo_tarifas_vigentes_v"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_top_tarifas_por_codigo: {
        Args: {
          p_contenedor_code: string
          p_destino_code: string
          p_fecha?: string
          p_organization_id?: string
          p_origen_code: string
        }
        Returns: {
          agente_id: string | null
          agente_nombre: string | null
          agente_proveedor_id: string | null
          agente_proveedor_nombre: string | null
          dias_credito: number | null
          dias_libres_almacenaje_lcl: number | null
          dias_libres_demoras: number | null
          estado: string | null
          flete_base: number | null
          frecuencia_resuelta: string | null
          id: string | null
          moneda: string | null
          naviera_carta_garantia_activa: boolean | null
          naviera_carta_garantia_vigente_hasta: string | null
          naviera_condicion_id: string | null
          naviera_demora_desde_dia: number | null
          naviera_demora_dia_6: number | null
          naviera_demora_hasta_dia: number | null
          naviera_demora_moneda: string | null
          naviera_dias_libres_default: number | null
          naviera_frecuencia: string | null
          naviera_id: string | null
          naviera_nombre: string | null
          naviera_tiene_carta_garantia: boolean | null
          organization_id: string | null
          puerto_destino_code: string | null
          puerto_destino_country: string | null
          puerto_destino_id: string | null
          puerto_destino_nombre: string | null
          puerto_origen_code: string | null
          puerto_origen_country: string | null
          puerto_origen_id: string | null
          puerto_origen_nombre: string | null
          recargos_total: number | null
          ruta_id: string | null
          tarifa_frecuencia_override: string | null
          tipo_contenedor_id: string | null
          tipo_contenedor_nombre: string | null
          total_comparable: number | null
          transit_time_dias: number | null
          vigente_desde: string | null
          vigente_hasta: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "costeo_tarifas_vigentes_v"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_tracking_public: { Args: { p_token: string }; Returns: Json }
      get_user_context: { Args: Record<PropertyKey, never>; Returns: Json }
      get_user_org_ids: { Args: { _user_id: string }; Returns: string[] }
      guardar_umbrales_reconciliacion: {
        Args: { p_alerta: number; p_critica: number; p_org: string }
        Returns: undefined
      }
      has_any_role: {
        Args: {
          _roles: Database["public"]["Enums"]["app_role"][]
          _user_id: string
        }
        Returns: boolean
      }
      has_any_role_efectivo: {
        Args: {
          _roles: Database["public"]["Enums"]["app_role"][]
          _user_id: string
        }
        Returns: boolean
      }
      has_any_role_in_org: {
        Args: {
          _org: string
          _roles: Database["public"]["Enums"]["app_role"][]
          _user_id: string
        }
        Returns: boolean
      }
      has_any_role_in_org_exact: {
        Args: {
          _org: string
          _roles: Database["public"]["Enums"]["app_role"][]
          _user_id: string
        }
        Returns: boolean
      }
      has_org_role: {
        Args: {
          _org_id: string
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      has_role_in_org: {
        Args: {
          _org: string
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      historial_factura: {
        Args: { p_factura_id: string; p_limite?: number }
        Returns: {
          accion: string
          created_at: string
          detalles: Json
          entidad_id: string
          entidad_nombre: string
          id: string
          modulo: string
          usuario_email: string
          usuario_id: string
        }[]
      }
      historial_fecha_entrega: {
        Args: { p_embarque: string }
        Returns: {
          documento_nombre: string
          estado: string
          fecha_anterior: string
          fecha_propuesta: string
          id: string
          motivo: string
          motivo_resolucion: string
          responsable: string
          resuelto_en: string
          solicitado_en: string
          solicitante: string
        }[]
      }
      historial_proveedor_factura: {
        Args: { p_id: string }
        Returns: {
          actor_email: string
          descripcion: string
          detalles: Json
          moneda: string
          monto: number
          tipo: string
          ts: string
        }[]
      }
      hueco_facturacion_count: {
        Args: { p_limite_eta?: string; p_organization_id?: string }
        Returns: number
      }
      idempotency_claim: { Args: { _fn: string; _key: string }; Returns: Json }
      idempotency_store: {
        Args: { _key: string; _response: Json }
        Returns: undefined
      }
      invoice_cobertura: {
        Args: { p_factura: string; p_inicio: string; p_org: string }
        Returns: Json
      }
      invoice_control: { Args: { p_factura: string }; Returns: Json }
      invoice_documentar: {
        Args: { p_datos?: Json; p_factura: string }
        Returns: Json
      }
      invoice_documentar_previo: {
        Args: { p_datos?: Json; p_factura: string }
        Returns: Json
      }
      is_demo_user: { Args: { _user_id: string }; Returns: boolean }
      is_finance: { Args: { _user_id: string }; Returns: boolean }
      is_operations: { Args: { _user_id: string }; Returns: boolean }
      is_org_admin: {
        Args: { _org_id: string; _user_id: string }
        Returns: boolean
      }
      is_org_member: { Args: { p_org: string }; Returns: boolean }
      is_sales: { Args: { _user_id: string }; Returns: boolean }
      is_soft_delete_table: { Args: { _table: string }; Returns: boolean }
      letra_empresa_crm: {
        Args: { "": Database["public"]["Tables"]["crm_empresas"]["Row"] }
        Returns: {
          error: true
        } & "the function public.letra_empresa_crm with parameter or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache"
      }
      letra_oportunidad_crm: {
        Args: { "": Database["public"]["Tables"]["crm_oportunidades"]["Row"] }
        Returns: {
          error: true
        } & "the function public.letra_oportunidad_crm with parameter or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache"
      }
      liberar_claim_facturapi_huerfano: {
        Args: { p_factura_id: string; p_min_edad_minutos?: number }
        Returns: boolean
      }
      liberar_claim_rep_huerfano: {
        Args: { p_min_edad_minutos?: number; p_pago_id: string }
        Returns: boolean
      }
      liberar_conceptos_de_proforma: {
        Args: { p_proforma_id: string }
        Returns: number
      }
      libro_pagos: {
        Args: { p_desde: string; p_hasta: string; p_org?: string }
        Returns: Json
      }
      limpiar_cancellation_status_verificado: {
        Args: { p_factura_id: string; p_remote_cancellation_status: string }
        Returns: Json
      }
      list_idempotency_log: {
        Args: { _limit?: number; _offset?: number }
        Returns: {
          created_at: string
          fn: string
          has_response: boolean
          hits: number
          key: string
          pending: boolean
          user_email: string
          user_id: string
        }[]
      }
      list_trash: {
        Args: { _limit?: number; _offset?: number; _table: string }
        Returns: {
          deleted_at: string
          deleted_by: string
          deleted_by_email: string
          id: string
          label: string
          organization_id: string
        }[]
      }
      list_trash_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          tabla: string
          total: number
        }[]
      }
      log_client_error_v1: {
        Args: {
          p_app_version?: string
          p_component_stack?: string
          p_message: string
          p_request_id?: string
          p_route?: string
          p_stack?: string
          p_user_agent?: string
        }
        Returns: string
      }
      lp_accrual: {
        Args: {
          p_cutoff: string
          p_data: Json
          p_id: string
          p_kind: string
          p_org: string
        }
        Returns: Json
      }
      lp_ack: { Args: { p_changes: Json; p_org: string }; Returns: undefined }
      lp_adjustment: {
        Args: { p_org: string; p_source: string; result: Json }
        Returns: Json
      }
      lp_admin_action: {
        Args: {
          p_action: string
          p_actor: string
          p_org: string
          p_reason: string
          p_request: string
          p_revision: number
        }
        Returns: Json
      }
      lp_admin_read: {
        Args: {
          p_actor: string
          p_filter: string
          p_org: string
          p_page: number
          p_search: string
        }
        Returns: Json
      }
      lp_applications: {
        Args: { is_lot: boolean; k: string; p_org: string; source_id: string }
        Returns: Json
      }
      lp_balances: { Args: { p_org: string; p_period: string }; Returns: Json }
      lp_bank_ack: {
        Args: {
          p_error: string
          p_id: string
          p_lease: string
          p_received: string
          p_version: number
        }
        Returns: boolean
      }
      lp_bank_at: {
        Args: { as_of: string; bank: string; p_org: string }
        Returns: number
      }
      lp_bank_next: { Args: { p_id?: string }; Returns: Json }
      lp_bank_opening: {
        Args: {
          p_cutoff: string
          p_kind: string
          p_org: string
          p_source: string
          result: Json
        }
        Returns: Json
      }
      lp_cancellation: {
        Args: { p_kind: string; p_org: string; p_source: string; result: Json }
        Returns: Json
      }
      lp_capture_row: { Args: { p_table: string; r: Json }; Returns: undefined }
      lp_capture_row_before_accruals: {
        Args: { p_table: string; r: Json }
        Returns: undefined
      }
      lp_claim: {
        Args: { p_org: string }
        Returns: {
          attempts: number
          created_at: string
          history_month: string | null
          id: string
          kind: string
          next_attempt: string
          org: string
          payload: Json | null
          poliza_id: string | null
          reason: string | null
          seq: number
          source: string
          source_digest: string | null
          status: string
          version: number
        }[]
        SetofOptions: {
          from: "*"
          to: "lp_outbox"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      lp_closing_components: {
        Args: { p_metric: string; p_org: string; p_period: string }
        Returns: {
          currency: string
          day: string
          kind: string
          nominal: number
          parts: Json
          rate: number
          reference: string
          source: string
          value: number
        }[]
      }
      lp_closing_coverage: {
        Args: { p_cutoff: string; p_org: string; p_period: string }
        Returns: {
          awaiting_delivery: boolean
          currency: string
          day: string
          issue: string
          kind: string
          nominal: number
          parts: Json
          rate: number
          reference: string
          source: string
        }[]
      }
      lp_closing_cutoff: {
        Args: { p_org: string; p_period: string }
        Returns: string
      }
      lp_closing_detail: {
        Args: {
          p_metric?: string
          p_org: string
          p_page?: number
          p_period: string
        }
        Returns: Json
      }
      lp_closing_origin: {
        Args: { p_org: string; p_page?: number; p_period: string }
        Returns: Json
      }
      lp_closing_summary: {
        Args: { p_org: string; p_period: string }
        Returns: Json
      }
      lp_commission_support: {
        Args: { p_data: Json; p_kind: string; p_org: string; p_source: string }
        Returns: Json
      }
      lp_consume_bank_pulse: { Args: { p_digest: string }; Returns: Json }
      lp_cron_authorized: { Args: { p_digest: string }; Returns: boolean }
      lp_customs_category: { Args: { label: string }; Returns: string }
      lp_day: { Args: { t: string }; Returns: string }
      lp_document_split: {
        Args: { doc: string; face: number; k: string; p_org: string }
        Returns: Json
      }
      lp_document_split_gross: {
        Args: { doc: string; face: number; k: string; p_org: string }
        Returns: Json
      }
      lp_enqueue: {
        Args: { p_kind: string; p_org: string; p_source: string }
        Returns: undefined
      }
      lp_enrich_dates: {
        Args: {
          base: Json
          p_cutoff: string
          p_kind: string
          p_org: string
          p_source: string
        }
        Returns: Json
      }
      lp_enrich_fx: {
        Args: {
          base: Json
          p_cutoff: string
          p_kind: string
          p_org: string
          p_source: string
        }
        Returns: Json
      }
      lp_enrich_fx_before_0170: {
        Args: {
          base: Json
          p_cutoff: string
          p_kind: string
          p_org: string
          p_source: string
        }
        Returns: Json
      }
      lp_exception_action: {
        Args: {
          p_action: string
          p_actor: string
          p_event: string
          p_org: string
          p_owner?: string
          p_revision: number
        }
        Returns: Json
      }
      lp_exception_area: {
        Args: { p_cause: string; p_kind: string; p_ship: string }
        Returns: string
      }
      lp_exception_hint: {
        Args: { p_kind: string; p_reason: string; p_status: string }
        Returns: string
      }
      lp_exception_history: {
        Args: {
          p_actor: string
          p_event: string
          p_org: string
          p_page?: number
        }
        Returns: Json
      }
      lp_exception_manager: {
        Args: { p_actor: string; p_org: string }
        Returns: boolean
      }
      lp_exception_roster: {
        Args: { p_org: string }
        Returns: {
          id: string
          manager: boolean
          name: string
          role: string
        }[]
      }
      lp_exception_rows: {
        Args: {
          p_actor: string
          p_closed: boolean
          p_event: string
          p_manage: boolean
          p_org: string
        }
        Returns: {
          area: string
          created_at: string
          day: string
          id: string
          kind: string
          owner_id: string
          owner_name: string
          reason: string
          reference: string
          revision: number
          shipment_id: string
          source: string
          stage: string
          status: string
          suggestion: string
          updated_at: string
          version: number
        }[]
      }
      lp_exceptions: {
        Args: { p_actor: string; p_org: string; p_query?: Json }
        Returns: Json
      }
      lp_history_action: {
        Args: {
          p_digest: string
          p_doc: Json
          p_payload: Json
          p_status: string
        }
        Returns: string
      }
      lp_history_month: {
        Args: { p_cutoff: string; p_doc: Json }
        Returns: string
      }
      lp_history_plan: {
        Args: { p_cutoff: string; p_month: string; p_org: string }
        Returns: Json
      }
      lp_history_preview: {
        Args: { p_cutoff: string; p_month: string; p_org: string }
        Returns: Json
      }
      lp_history_sources: {
        Args: { p_cutoff: string; p_month: string; p_org: string }
        Returns: {
          doc: Json
          kind: string
          source: string
        }[]
      }
      lp_identify_commission: {
        Args: { base: Json; p_org: string; p_source: string }
        Returns: Json
      }
      lp_open_at: {
        Args: { as_of: string; doc: string; k: string; p_org: string }
        Returns: number
      }
      lp_origin_inspection: {
        Args: { p_id: string; p_org: string; p_scope: string }
        Returns: Json
      }
      lp_paridad_cobro: {
        Args: { p_org: string; p_pago: string }
        Returns: Json
      }
      lp_prepare_history: {
        Args: {
          p_actor?: string
          p_cutoff: string
          p_expected_month: string
          p_month: string
          p_org: string
        }
        Returns: Json
      }
      lp_rate: {
        Args: { currency: string; documented: number; fiscal_day: string }
        Returns: number
      }
      lp_refresh_alerts: { Args: { p_org: string }; Returns: undefined }
      lp_rep_lote: {
        Args: {
          p_cutoff: string
          p_org: string
          p_source: string
          result: Json
        }
        Returns: Json
      }
      lp_sale_coverage: {
        Args: { p_id: string; p_org: string }
        Returns: {
          billed_on: string
          covered: number
          issue: string
        }[]
      }
      lp_schedule_bank_pulse: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      lp_seed: { Args: { p_cutoff: string; p_org: string }; Returns: number }
      lp_source: {
        Args: {
          p_cutoff: string
          p_kind: string
          p_org: string
          p_source: string
        }
        Returns: Json
      }
      lp_source_base: {
        Args: {
          p_cutoff: string
          p_kind: string
          p_org: string
          p_source: string
        }
        Returns: Json
      }
      lp_source_before_accruals: {
        Args: {
          p_cutoff: string
          p_kind: string
          p_org: string
          p_source: string
        }
        Returns: Json
      }
      lp_source_before_cost_coverage: {
        Args: {
          p_cutoff: string
          p_kind: string
          p_org: string
          p_source: string
        }
        Returns: Json
      }
      lp_source_before_evidence: {
        Args: {
          p_cutoff: string
          p_kind: string
          p_org: string
          p_source: string
        }
        Returns: Json
      }
      lp_source_before_fin19: {
        Args: {
          p_cutoff: string
          p_kind: string
          p_org: string
          p_source: string
        }
        Returns: Json
      }
      lp_source_before_integrity: {
        Args: {
          p_cutoff: string
          p_kind: string
          p_org: string
          p_source: string
        }
        Returns: Json
      }
      lp_source_before_recovery: {
        Args: {
          p_cutoff: string
          p_kind: string
          p_org: string
          p_source: string
        }
        Returns: Json
      }
      lp_source_digest: { Args: { p_data: Json }; Returns: string }
      lp_source_with_pdf: {
        Args: {
          p_cutoff: string
          p_kind: string
          p_org: string
          p_source: string
        }
        Returns: Json
      }
      lp_technical_counts: { Args: { p_org: string }; Returns: Json }
      lp_technical_failures: {
        Args: { p_org: string }
        Returns: {
          id: string
          retryable: boolean
        }[]
      }
      marcar_facturas_vencidas: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      marcar_proforma_facturada: {
        Args: {
          p_fecha: string
          p_folio: string
          p_id: string
          p_request_id?: string
        }
        Returns: undefined
      }
      materializar_factura_retencion_garantia: {
        Args: { p_garantia_id: string }
        Returns: string
      }
      mcp_erp: {
        Args: { p_accion: string; p_datos: Json; p_org: string }
        Returns: Json
      }
      mcp_oauth_alta: {
        Args: {
          p_actor: string
          p_client: string
          p_issuer: string
          p_org: string
          p_prepare: boolean
          p_subject: string
          p_vence: string
        }
        Returns: string
      }
      mcp_oauth_servicio: {
        Args: {
          p_action: string
          p_args: Json
          p_client: string
          p_issuer: string
          p_prepare: boolean
          p_subject: string
        }
        Returns: Json
      }
      mcp_operacion_embarque: {
        Args: {
          p_accion: string
          p_datos: Json
          p_huella: string
          p_perfil: string
        }
        Returns: Json
      }
      mcp_permiso_rep: {
        Args: { p_acceso?: string; p_habilitado?: boolean; p_org: string }
        Returns: Json
      }
      mcp_permiso_rep_agrupado: {
        Args: { p_acceso?: string; p_habilitado?: boolean; p_org: string }
        Returns: Json
      }
      mcp_rep_contexto: {
        Args: {
          p_cuenta?: string
          p_huella: string
          p_original?: string
          p_perfil: string
          p_solicitud?: string
        }
        Returns: Json
      }
      mcp_servicio: {
        Args: { p_accion: string; p_datos: Json; p_huella: string }
        Returns: Json
      }
      mcp_validar_propuesta_rep: {
        Args: {
          p_org: string
          p_original: string
          p_pago: string
          p_revision: string
          p_solicitud: string
        }
        Returns: boolean
      }
      migrar_roles_legacy_dry_run: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      migrar_roles_legacy_ejecutar: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      monto_pago_en_moneda_factura: {
        Args: {
          p_moneda_factura: string
          p_moneda_pago: string
          p_monto: number
          p_tc_pago: number
        }
        Returns: number
      }
      monto_pago_proveedor_en_moneda_factura: {
        Args: {
          p_es_anticipo_aplicado: boolean
          p_moneda_factura: string
          p_moneda_pago: string
          p_monto: number
          p_monto_en_moneda_factura: number
          p_tc_pago: number
        }
        Returns: number
      }
      movimiento_origen_por_hash: { Args: { p_hash: string }; Returns: string }
      nc_aplicadas_en_moneda_factura: {
        Args: { p_factura_id: string }
        Returns: number
      }
      nc_convertida_a_moneda_factura: {
        Args: {
          p_moneda_factura: string
          p_moneda_nc: string
          p_monto: number
          p_tc_factura: number
          p_tc_nc: number
        }
        Returns: number
      }
      notificacion_cliente_marcar_leida: {
        Args: { p_id: string }
        Returns: undefined
      }
      notificaciones_cliente_marcar_todas_leidas: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      notificar_uuid_cancelado_sat: {
        Args: { p_facturas: Json; p_org: string }
        Returns: number
      }
      obtener_costos_cotizacion_version: {
        Args: { p_cotizacion_id: string; p_version?: number }
        Returns: Json[]
      }
      obtener_defaults_facturacion_cliente: {
        Args: { p_cliente_id: string }
        Returns: {
          cc_emails: string[]
          destinatarios_emails: string[]
          forma_pago: string
          metodo_pago: string
          uso_cfdi: string
        }[]
      }
      obtener_evaluacion_fiscal_embarque: {
        Args: { p_embarque_id: string }
        Returns: Json
      }
      obtener_intento_nota_credito_isr: {
        Args: { p_claim: string; p_nota_id: string; p_organization_id: string }
        Returns: Json
      }
      obtener_intento_rep_isr: {
        Args: { p_claim: string; p_organization_id: string; p_pago_id: string }
        Returns: Json
      }
      obtener_intento_timbrado_isr: {
        Args: {
          p_claim: string
          p_factura_id: string
          p_organization_id: string
        }
        Returns: Json
      }
      obtener_perfil_fiscal_emisor: {
        Args: { p_ambiente: string; p_org_id: string }
        Returns: Json
      }
      obtener_top_tarifas: {
        Args: {
          p_fecha?: string
          p_limit?: number
          p_ruta_id: string
          p_tipo_contenedor_id: string
        }
        Returns: {
          agente_nombre: string
          dias_credito: number
          dias_libres_demoras: number
          flete_base: number
          moneda: string
          naviera_nombre: string
          puerto_destino_nombre: string
          puerto_origen_nombre: string
          recargos_total: number
          tarifa_id: string
          total_comparable: number
          transit_time_dias: number
          vigente_hasta: string
        }[]
      }
      operaciones_stats: { Args: Record<PropertyKey, never>; Returns: Json }
      operadores_distintos: {
        Args: Record<PropertyKey, never>
        Returns: {
          operador: string
        }[]
      }
      org_requerida: { Args: { p_org: string }; Returns: string }
      org_scope: { Args: Record<PropertyKey, never>; Returns: string }
      pago_detalle: { Args: { p_id: string; p_tipo: string }; Returns: Json }
      pago_rep_anulado: { Args: { p_estado_rep: string }; Returns: boolean }
      pnl_financiero_embarque: { Args: { _embarque_id: string }; Returns: Json }
      portal_almacenajes: {
        Args: { p_servicio_id?: string }
        Returns: {
          almacen: string
          descripcion_mercancia: string
          dias_estadia: number
          embarque_id: string
          estado: string
          expediente: string
          fecha_ingreso_estimada: string
          fecha_ingreso_real: string
          fecha_salida_estimada: string
          fecha_salida_real: string
          id: string
          salida: Json
          ventas: Json
        }[]
      }
      portal_embarques_distribucion: {
        Args: { p_clientes: string[] }
        Returns: {
          estado: string
          total: number
        }[]
      }
      portal_factura_resumen_saldo: {
        Args: { p_factura_id: string }
        Returns: {
          notas_credito: number
          num_notas: number
          num_pagos: number
          pagado: number
          saldo: number
          total: number
        }[]
      }
      portal_obtener_proforma_por_token: {
        Args: { p_token: string }
        Returns: Json
      }
      portal_orden_eta: {
        Args: {
          fila: Omit<
            Database["public"]["Tables"]["embarques"]["Row"],
            Database["public"]["Tables"]["embarques"]["ComputedFields"]
          >
        }
        Returns: number[]
      }
      portal_responder_cotizacion: {
        Args: {
          p_comentario?: string
          p_cotizacion_id: string
          p_respuesta: string
        }
        Returns: Json
      }
      portal_responder_por_token: {
        Args: { p_motivo?: string; p_respuesta: string; p_token: string }
        Returns: Json
      }
      portal_responder_proforma: {
        Args: { p_motivo?: string; p_proforma_id: string; p_respuesta: string }
        Returns: Json
      }
      portal_saldos_facturas_pagadas: {
        Args: { p_factura_ids: string[] }
        Returns: {
          factura_id: string
          notas_credito: number
          pagado: number
          saldo: number
        }[]
      }
      portal_solicitar_cotizacion: {
        Args: {
          p_cliente_id: string
          p_descripcion_mercancia?: string
          p_destino: string
          p_modo: Database["public"]["Enums"]["modo_transporte"]
          p_notas?: string
          p_origen: string
          p_tipo: Database["public"]["Enums"]["tipo_operacion"]
          p_tipo_contenedor?: string
          p_tipo_embarque?: string
        }
        Returns: {
          folio: string
          id: string
        }[]
      }
      portal_solicitar_cotizacion_v2: {
        Args: {
          p_cliente_id: string
          p_descripcion_mercancia?: string
          p_destino: string
          p_modo: Database["public"]["Enums"]["modo_transporte"]
          p_notas?: string
          p_origen: string
          p_puerto_destino_id?: string
          p_puerto_origen_id?: string
          p_tipo: Database["public"]["Enums"]["tipo_operacion"]
          p_tipo_contenedor?: string
          p_tipo_embarque?: string
        }
        Returns: {
          folio: string
          id: string
        }[]
      }
      portal_update_contacto: {
        Args: { _nombre: string; _telefono: string }
        Returns: undefined
      }
      preparar_revision_fiscal_embarque: {
        Args: {
          p_cliente_id: string
          p_conceptos_venta: Json
          p_embarque_id: string
          p_expected_updated_at: string
        }
        Returns: Json
      }
      prevalidar_emision_isr_factura: {
        Args: { p_factura_id: string }
        Returns: Json
      }
      previsualizar_consolidacion_complementaria: {
        Args: {
          p_costos?: Json
          p_destino: string
          p_org: string
          p_origen: string
        }
        Returns: Json
      }
      previsualizar_consolidacion_documental: {
        Args: { p_destino: string; p_org: string; p_origen: string }
        Returns: Json
      }
      previsualizar_corte_cxc: {
        Args: { p_fecha: string; p_org: string }
        Returns: Json
      }
      pricing_vinculo_cliente_disponible: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      profit_por_cliente: {
        Args: {
          _cliente_id?: string
          _fecha_desde?: string
          _fecha_hasta?: string
          _modo?: string
        }
        Returns: {
          cliente_id: string
          cliente_nombre: string
          costo_mxn: number
          costo_usd: number
          embarques_sin_tc: number
          total_embarques: number
          venta_mxn: number
          venta_usd: number
        }[]
      }
      profit_por_embarque: {
        Args: Record<PropertyKey, never>
        Returns: {
          costo_mxn: number
          costo_mxn_from_eur: number
          costo_mxn_from_usd: number
          costo_mxn_native: number
          costo_usd: number
          embarque_id: string
          tipo_cambio_eur: number
          tipo_cambio_usd: number
          venta_mxn: number
          venta_mxn_from_eur: number
          venta_mxn_from_usd: number
          venta_mxn_native: number
          venta_usd: number
        }[]
      }
      programar_pago_proveedor: {
        Args: { p_factura_id: string; p_fecha?: string }
        Returns: string
      }
      promover_embarque_por_liquidar: {
        Args: { p_embarque_id: string }
        Returns: boolean
      }
      proveedor_estado_cuenta: {
        Args: { p_proveedor_id: string }
        Returns: Json
      }
      proveedor_estado_cuenta_movimientos: {
        Args: {
          p_desde?: string
          p_hasta?: string
          p_limite?: number
          p_offset?: number
          p_proveedor_id: string
        }
        Returns: Json
      }
      proveedor_inteligencia: {
        Args: { p_proveedor_id: string }
        Returns: Json
      }
      proveedor_salud: { Args: { p_proveedor_id: string }; Returns: Json }
      proveedores_listado: {
        Args: {
          p_categoria?: string
          p_limit?: number
          p_offset?: number
          p_organization_id?: string
          p_origen?: string
          p_search?: string
          p_subtipo_gasto?: string
          p_tipo?: string
        }
        Returns: {
          categoria: Database["public"]["Enums"]["categoria_proveedor"]
          contacto: string
          estado_alta: string
          id: string
          moneda_preferida: Database["public"]["Enums"]["moneda"]
          monto_pendiente: number
          nombre: string
          origen_proveedor: string
          pais: string
          rfc: string
          subtipo_gasto: Database["public"]["Enums"]["subtipo_gasto_operativo"]
          tipo: Database["public"]["Enums"]["tipo_proveedor"]
          total_count: number
          total_operaciones: number
        }[]
      }
      provision_organization: {
        Args: { p_nombre: string; p_owner_user_id: string; p_rfc: string }
        Returns: string
      }
      puede_aprobar_tarifa_cotizacion: {
        Args: { _org?: string; _user_id?: string }
        Returns: boolean
      }
      puede_escribir_cotizaciones: {
        Args: { _user_id?: string }
        Returns: boolean
      }
      puede_ver_costos_cotizacion: {
        Args: { _user_id?: string }
        Returns: boolean
      }
      puede_ver_costos_cotizacion_propia: {
        Args: { _cotizacion_id: string; _user_id?: string }
        Returns: boolean
      }
      puede_ver_costos_dashboard: {
        Args: { _user_id?: string }
        Returns: boolean
      }
      puede_ver_dashboard_direccion: {
        Args: { _user_id?: string }
        Returns: boolean
      }
      purgar_embarque_cascade: {
        Args: { p_embarque_id: string }
        Returns: undefined
      }
      purgar_facturapi_webhook_eventos: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      purge_app_logs_old: { Args: Record<PropertyKey, never>; Returns: number }
      purge_record: {
        Args: { _id: string; _table: string }
        Returns: undefined
      }
      reabrir_embarque: {
        Args: {
          p_embarque_id: string
          p_motivo: string
          p_request_id?: string
          p_usuario_email: string
        }
        Returns: Json
      }
      reactivar_cotizacion_rpc: { Args: { p_id: string }; Returns: string }
      reactivar_factura_entrante: {
        Args: { p_documento_id: string }
        Returns: undefined
      }
      reasignar_coordinador_handover: {
        Args: {
          p_coordinador_id: string
          p_coordinador_previo?: string
          p_cotizacion_id: string
          p_request_id: string
        }
        Returns: undefined
      }
      reasignar_pago_factura: {
        Args: {
          p_caso_id?: string
          p_factura_destino_id: string
          p_ordenante_nombre?: string
          p_ordenante_rfc?: string
          p_pago_id: string
        }
        Returns: string
      }
      recalc_factura_retenciones: {
        Args: { p_factura_id: string }
        Returns: undefined
      }
      recalc_factura_totales: {
        Args: { p_factura_id: string }
        Returns: undefined
      }
      recalcular_cobro_embarques: {
        Args: { p_embarque_ids: string[] }
        Returns: undefined
      }
      recalcular_estado_liquidacion_concepto: {
        Args: { p_concepto_id: string }
        Returns: undefined
      }
      recalcular_estado_liquidacion_factura: {
        Args: { p_factura_id: string }
        Returns: undefined
      }
      recalcular_subtotal_cotizacion: {
        Args: { p_cotizacion_id: string }
        Returns: number
      }
      rechazar_documento_embarque: {
        Args: { _doc_id: string; _motivo: string }
        Returns: undefined
      }
      rechazar_factura_entrante: {
        Args: { p_documento_id: string; p_motivo: string }
        Returns: undefined
      }
      recompute_embarque_tiene_proforma: {
        Args: { p_embarque_id: string }
        Returns: undefined
      }
      recotizar_cotizacion: {
        Args: { p_cotizacion_id: string; p_motivo: string }
        Returns: Json
      }
      reemplazar_conceptos_entrante: {
        Args: { p_conceptos: Json; p_documento_id: string }
        Returns: number
      }
      reemplazar_conceptos_factura_proveedor: {
        Args: {
          p_conceptos: Json
          p_expected_updated_at?: string
          p_factura_id: string
          p_impuestos_no_desglosados?: Json
        }
        Returns: number
      }
      reemplazar_demoras_tramos_rpc: {
        Args: {
          p_naviera_condicion_id: string
          p_tipo_contenedor_id: string
          p_tramos: Json
        }
        Returns: number
      }
      refacturacion_expediente: { Args: { p_caso_id: string }; Returns: Json }
      refacturacion_set_paso: {
        Args: { p_caso_id: string; p_paso: number }
        Returns: undefined
      }
      refacturacion_simular_paso: {
        Args: { p_caso_id: string; p_paso: number }
        Returns: Json
      }
      refacturacion_validar_consistencia: {
        Args: { p_caso_id: string }
        Returns: Json
      }
      refacturar_proforma_rpc: {
        Args: { p_proforma_id: string }
        Returns: Json
      }
      refrescar_garantia_desde_tarifa: {
        Args: { p_embarque_id: string }
        Returns: number
      }
      regenerar_movimiento_pago_proveedor: {
        Args: { p_pago_id: string }
        Returns: string
      }
      registrar_anticipo_proveedor: {
        Args: {
          p_cuenta_bancaria_id?: string
          p_embarque_id?: string
          p_fecha_anticipo?: string
          p_metodo_pago?: string
          p_moneda: Database["public"]["Enums"]["moneda"]
          p_monto: number
          p_notas?: string
          p_proveedor_id: string
          p_referencia?: string
          p_request_id?: string
          p_tipo_cambio_usd?: number
        }
        Returns: {
          created_at: string
          created_by: string | null
          cuenta_bancaria_id: string | null
          deleted_at: string | null
          deleted_by: string | null
          devuelto_at: string | null
          devuelto_by: string | null
          embarque_id: string | null
          estado: string
          fecha_anticipo: string
          fecha_devolucion: string | null
          id: string
          medio_devolucion: string | null
          metodo_pago: string | null
          moneda: Database["public"]["Enums"]["moneda"]
          monto: number
          monto_devuelto: number | null
          motivo_cancelacion: string | null
          motivo_devolucion: string | null
          notas: string | null
          organization_id: string
          proveedor_id: string
          referencia: string | null
          referencia_devolucion: string | null
          saldo_disponible: number
          tipo_cambio_usd: number | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "anticipos_proveedor"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      registrar_bitacora: {
        Args: {
          p_accion: string
          p_detalles?: Json
          p_entidad_id?: string
          p_entidad_nombre?: string
          p_modulo: string
          p_organization_id?: string
          p_usuario_id?: string
        }
        Returns: undefined
      }
      registrar_comision_pendiente: {
        Args: {
          p_etapa: string
          p_motivo: string
          p_organization_id: string
          p_pago_factura_id: string
          p_sqlerrm: string
          p_sqlstate: string
        }
        Returns: undefined
      }
      registrar_evento_tracking_embarque: {
        Args: {
          p_accion: string
          p_embarque_id: string
          p_fecha: string
          p_organization_id?: string
          p_request_id: string
          p_ubicacion: string
        }
        Returns: string
      }
      registrar_pago_cliente_lote: { Args: { p_payload: Json }; Returns: Json }
      registrar_pago_factura_atomico: {
        Args: {
          p_client_request_id?: string
          p_cuenta_bancaria_id?: string
          p_diferencia_cambiaria_mxn?: number
          p_factura_id: string
          p_fecha_pago: string
          p_forma_pago: string
          p_moneda: string
          p_monto: number
          p_monto_aplicado_factura: number
          p_notas?: string
          p_referencia?: string
          p_tipo_cambio: number
        }
        Returns: Json
      }
      registrar_pago_liquidacion: {
        Args: {
          p_fecha_pago: string
          p_liquidacion_id: string
          p_metodo_pago: string
          p_notas?: string
          p_referencia?: string
        }
        Returns: {
          aprobada_at: string | null
          aprobada_por: string | null
          cancelada_at: string | null
          cancelada_por: string | null
          creada_por: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          estado: string
          fecha_pago: string | null
          id: string
          metodo_pago: string | null
          motivo_cancelacion: string | null
          notas: string | null
          organization_id: string
          periodo: string
          referencia: string | null
          total_mxn: number
          updated_at: string
          vendedora_id: string
        }
        SetofOptions: {
          from: "*"
          to: "liquidaciones_comision"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      registrar_pago_proveedor_atomico: {
        Args: {
          p_client_request_id?: string
          p_cuenta_bancaria_id?: string
          p_diferencia_cambiaria_mxn?: number
          p_factura_id: string
          p_fecha_pago: string
          p_metodo_pago: string
          p_moneda: string
          p_monto: number
          p_notas?: string
          p_referencia?: string
          p_tipo_cambio_usd?: number
        }
        Returns: Json
      }
      registrar_pago_proveedor_lote: {
        Args: { p_payload: Json }
        Returns: string
      }
      registrar_perfil_fiscal_emisor: {
        Args: {
          p_actor: string
          p_ambiente: string
          p_credenciales_actualizadas_at: string
          p_datos: Json
          p_org_id: string
          p_version_esperada: number
        }
        Returns: string
      }
      registrar_resultado_nota_credito_isr: {
        Args: {
          p_claim: string
          p_estado: string
          p_nota_id: string
          p_organization_id: string
          p_resultado: Json
        }
        Returns: Json
      }
      registrar_resultado_rep_isr: {
        Args: {
          p_claim: string
          p_estado: string
          p_organization_id: string
          p_pago_id: string
          p_resultado: Json
        }
        Returns: Json
      }
      registrar_resultado_timbrado_isr: {
        Args: {
          p_claim: string
          p_estado: string
          p_factura_id: string
          p_resultado: Json
        }
        Returns: Json
      }
      registrar_traspaso_bancario: {
        Args: {
          p_client_request_id?: string
          p_comision?: number
          p_concepto?: string
          p_cuenta_destino_id: string
          p_cuenta_origen_id: string
          p_fecha: string
          p_monto_origen: number
          p_referencia?: string
          p_tipo_cambio?: number
        }
        Returns: string
      }
      rep_agrupado: {
        Args: {
          p_acceso: string
          p_actor: string
          p_datos: Json
          p_movimiento: string
          p_org: string
          p_paso: string
        }
        Returns: Json
      }
      rep_agrupado_mcp: {
        Args: { p_huella: string; p_perfil: string }
        Returns: Json
      }
      rep_fuente_fiscal: {
        Args: { p_org: string; p_original: string; p_pago: string }
        Returns: Json
      }
      reportes_resumen: {
        Args: {
          p_fecha_desde?: string
          p_fecha_hasta?: string
          p_modo?: string
        }
        Returns: Json
      }
      reprocesar_comisiones_job: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      reprocesar_comisiones_pendientes: {
        Args: { p_org?: string }
        Returns: {
          procesadas: number
          resueltas: number
        }[]
      }
      reseed_organization_catalogs: {
        Args: { p_org_id: string }
        Returns: Json
      }
      reservar_evento_facturapi_webhook: {
        Args: {
          p_event_id: string
          p_organization_id: string
          p_payload?: Json
        }
        Returns: Json
      }
      reservar_folio_factura: {
        Args: { _serie_id: string }
        Returns: {
          folio: number
          numero: string
        }[]
      }
      reservar_nota_credito_isr: {
        Args: {
          p_actor: string
          p_nota_id: string
          p_organization_id: string
          p_updated_at: string
        }
        Returns: Json
      }
      reservar_proforma_email: {
        Args: {
          p_intento: string
          p_portal_base: string
          p_proforma_id: string
          p_reserva: string
          p_solicitud: Json
          p_usuario_id: string
        }
        Returns: Json
      }
      reservar_rep_isr: {
        Args: {
          p_actor: string
          p_esperado: Json
          p_organization_id: string
          p_pago_id: string
          p_updated_at: string
        }
        Returns: Json
      }
      reservar_timbrado_isr: {
        Args: {
          p_actor: string
          p_emisor_observado: Json
          p_factura_id: string
          p_prevalidacion: Json
        }
        Returns: Json
      }
      resolver_clave_sat: {
        Args: { p_descripcion: string; p_org: string }
        Returns: string
      }
      resolver_expediente_por_bl: {
        Args: { _bl_master: string; _tipo_op: string }
        Returns: string
      }
      resolver_fecha_entrega: {
        Args: { p_aprobar: boolean; p_motivo: string; p_solicitud: string }
        Returns: string
      }
      resolver_porcentaje_comision: {
        Args: {
          p_cliente_id: string
          p_embarque_id: string
          p_organization_id: string
          p_vendedora_id: string
        }
        Returns: number
      }
      resolver_producto_sat: {
        Args: { p_nombre: string; p_org: string }
        Returns: {
          clave_sat: string
          clave_unidad_sat: string
          id: string
          nombre: string
          nombre_unidad: string
          tasa_iva_default: number
          tipo_iva: string
        }[]
      }
      resolver_puerto_id: { Args: { p_valor: string }; Returns: string }
      resolver_reaprobacion_tarifa: {
        Args: { p_cotizacion_id: string; p_decision: string }
        Returns: undefined
      }
      resolver_sin_comision: {
        Args: { p_embarque_id: string }
        Returns: boolean
      }
      resolver_tipo_contenedor_id: {
        Args: { p_valor: string }
        Returns: string
      }
      restaurar_embarque_cascade: {
        Args: { p_embarque_id: string }
        Returns: undefined
      }
      restore_record: {
        Args: { _id: string; _table: string }
        Returns: undefined
      }
      retirar_factura_entrante: {
        Args: { p_documento_id: string }
        Returns: undefined
      }
      revalidar_tarifa_cotizacion: {
        Args: { p_cotizacion_id: string }
        Returns: Json
      }
      reversar_movimiento_cobro_rep_cancelado: {
        Args: { p_pago_id: string }
        Returns: Json
      }
      revertir_proforma_al_cancelar_sustitucion: {
        Args: { p_factura_id: string }
        Returns: string[]
      }
      revisar_cotizacion_fiscal: {
        Args: {
          p_cotizacion_id: string
          p_expected_fingerprint: string
          p_motivo: string
        }
        Returns: Json
      }
      revisar_vinculos_nc: {
        Args: { p_factura: string; p_nota: string }
        Returns: Json
      }
      revocar_usuario_portal_cliente: {
        Args: { p_id: string }
        Returns: undefined
      }
      rls_tenant_scope_ok: { Args: { _org: string }; Returns: boolean }
      rol_efectivo: {
        Args: { _org: string; _user_id: string }
        Returns: Database["public"]["Enums"]["app_role"]
      }
      roles_jerarquia: {
        Args: { _role: Database["public"]["Enums"]["app_role"] }
        Returns: Database["public"]["Enums"]["app_role"][]
      }
      run_auditoria_backfill_legacy: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      saldo_cuenta_bancaria: { Args: { p_cuenta_id: string }; Returns: number }
      saldo_factura: { Args: { p_factura_id: string }; Returns: number }
      saldo_factura_bruto: { Args: { p_factura_id: string }; Returns: number }
      saldo_factura_proveedor: { Args: { p_factura_id: string }; Returns: Json }
      seed_demo_organization: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      seed_demo_organization_core: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      seed_demo_organization_guarded: {
        Args: { p_skip_ms?: number }
        Returns: boolean
      }
      seed_presupuesto_categorias: {
        Args: { p_organization_id: string }
        Returns: undefined
      }
      seguimiento_auditoria_embarque: {
        Args: {
          p_embarque: string
          p_estado?: string
          p_motivo?: string
          p_revision?: string
        }
        Returns: Json
      }
      seguro_facturas_elegibles: {
        Args: {
          p_cursor_fecha?: string
          p_cursor_id?: string
          p_embarque_id: string
          p_limit?: number
          p_moneda: string
          p_prima: number
          p_seguro_id?: string
        }
        Returns: Json
      }
      seleccionar_lote_sat_semanal: {
        Args: { p_max_orgs?: number }
        Returns: {
          organization_id: string
        }[]
      }
      set_facturapi_api_key: {
        Args: { p_ambiente: string; p_api_key: string; p_org_id: string }
        Returns: undefined
      }
      set_garantia_estado: {
        Args: {
          p_estado?: string
          p_fecha_deposito?: string
          p_fecha_liberacion?: string
          p_id: string
          p_monto?: number
          p_notas?: string
          p_referencia?: string
        }
        Returns: {
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          embarque_contenedor_id: string
          embarque_id: string
          estado: string
          fecha_deposito: string | null
          fecha_liberacion: string | null
          fecha_limite_devolucion: string | null
          id: string
          monto_deposito_usd: number
          naviera_id: string | null
          notas: string | null
          organization_id: string
          proveedor_factura_id: string | null
          referencia_deposito: string | null
          tiene_carta_garantia: boolean
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "embarque_garantias_contenedor"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_iva_frontera_habilitada: {
        Args: { p_habilitada: boolean; p_org: string }
        Returns: undefined
      }
      set_margen_minimo_utilidad: { Args: { p_pct: number }; Returns: number }
      set_super_admin_org: { Args: { p_org: string }; Returns: undefined }
      sidebar_alert_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          embarques_demora: number
          facturas_vencidas: number
          garantias_atoradas: number
        }[]
      }
      siguiente_folio_cotizacion: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      siguiente_folio_cotizacion_prospecto: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      siguiente_folio_proveedor: { Args: { p_org_id: string }; Returns: string }
      siguiente_folio_traspaso: { Args: { p_org_id: string }; Returns: string }
      sincronizar_contenedores_embarque: {
        Args: { p_contenedores: Json; p_embarque_id: string }
        Returns: {
          bl_house: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          dias_libres_override: number | null
          embarque_id: string
          fecha_descarga: string | null
          fecha_devolucion: string | null
          id: string
          numero_contenedor: string
          orden: number
          organization_id: string
          peso_kg: number
          piezas: number
          tipo_contenedor: string
          updated_at: string
          volumen_m3: number
        }[]
        SetofOptions: {
          from: "*"
          to: "embarque_contenedores"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      soft_delete_pago_factura: {
        Args: { p_pago_id: string }
        Returns: undefined
      }
      soft_delete_pago_proveedor: {
        Args: { p_pago_id: string }
        Returns: undefined
      }
      soft_delete_proveedor_factura: {
        Args: { p_deleted_by?: string; p_factura_id: string }
        Returns: undefined
      }
      soft_delete_record: {
        Args: { _id: string; _table: string }
        Returns: undefined
      }
      solicitar_autorizacion_cotizacion: {
        Args: { p_id: string }
        Returns: Json
      }
      solicitar_fecha_entrega: {
        Args: {
          p_documento: string
          p_embarque: string
          p_fecha: string
          p_motivo: string
          p_request_id: string
        }
        Returns: string
      }
      solicitar_reaprobacion_tarifa: {
        Args: { p_cotizacion_id: string; p_delta_jsonb: Json }
        Returns: undefined
      }
      sugerir_embarques_para_proveedor: {
        Args: {
          _limit?: number
          _organization_id: string
          _proveedor_id: string
        }
        Returns: {
          cliente_nombre: string
          embarque_id: string
          estado: string
          eta: string
          etd: string
          expediente: string
          match_tipo: string
          score: number
        }[]
      }
      tc_dof_cobertura_faltante: {
        Args: Record<PropertyKey, never>
        Returns: {
          documento_id: string
          fecha: string
          moneda: string
          tabla: string
        }[]
      }
      tc_dof_moneda: {
        Args: { p_fecha: string; p_moneda: string }
        Returns: number
      }
      tc_dof_upsert_manual: {
        Args: { _eur?: number; _fecha: string; _usd: number }
        Returns: undefined
      }
      tc_dof_vigente: {
        Args: { _fecha?: string }
        Returns: {
          eur_mxn: number
          fecha: string
          fuente: string
          origen: string
          usd_mxn: number
        }[]
      }
      tc_para_documento: {
        Args: {
          _fecha: string
          _moneda: string
          _tc_documento?: number
          _tc_embarque?: number
        }
        Returns: {
          origen: string
          tc: number
        }[]
      }
      tolerancia_conciliacion_moneda: {
        Args: { p_moneda: string }
        Returns: number
      }
      transicion_embarque_valida: {
        Args: {
          p_actual: Database["public"]["Enums"]["estado_embarque"]
          p_nuevo: Database["public"]["Enums"]["estado_embarque"]
        }
        Returns: boolean
      }
      transicion_garantia_valida: {
        Args: { next: string; prev: string }
        Returns: boolean
      }
      validar_captura_entrante: {
        Args: { p_documento_id: string }
        Returns: Json
      }
      validar_cierre_embarque: {
        Args: { p_embarque_id: string }
        Returns: Json
      }
      validar_cotizacion_fiscal_envio: {
        Args: {
          p_cotizacion_id: string
          p_expected_fingerprint: string
          p_usuario_id: string
        }
        Returns: Json
      }
      venta_embarque_mxn_neta: {
        Args: { p_embarque_id: string; p_tc_eur: number; p_tc_usd: number }
        Returns: number
      }
      venta_facturada_embarques: {
        Args: { p_embarque_ids: string[] }
        Returns: {
          embarque_id: string
          moneda: string
          venta_doc: number
          venta_mxn: number
        }[]
      }
      vincular_anticipo_embarque: {
        Args: { p_embarque_id?: string; p_id: string }
        Returns: {
          created_at: string
          created_by: string | null
          cuenta_bancaria_id: string | null
          deleted_at: string | null
          deleted_by: string | null
          devuelto_at: string | null
          devuelto_by: string | null
          embarque_id: string | null
          estado: string
          fecha_anticipo: string
          fecha_devolucion: string | null
          id: string
          medio_devolucion: string | null
          metodo_pago: string | null
          moneda: Database["public"]["Enums"]["moneda"]
          monto: number
          monto_devuelto: number | null
          motivo_cancelacion: string | null
          motivo_devolucion: string | null
          notas: string | null
          organization_id: string
          proveedor_id: string
          referencia: string | null
          referencia_devolucion: string | null
          saldo_disponible: number
          tipo_cambio_usd: number | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "anticipos_proveedor"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      ambiente_facturapi: "sandbox" | "live"
      app_role:
        | "admin"
        | "operador"
        | "viewer"
        | "super_admin"
        | "cliente"
        | "vendedor"
        | "admin_org"
        | "gerente_operaciones"
        | "coordinador_logistico"
        | "ejecutivo_pricing"
        | "contador"
        | "tesorero"
        | "customer_service"
        | "gerente_visor"
        | "gerente_comercial"
        | "auxiliar_contable"
        | "ejecutivo_cobranza"
        | "agente_carga"
        | "broker"
      categoria_proveedor: "Logistico" | "GastoOperativo"
      crm_actividad_tipo: "llamada" | "email" | "reunion" | "tarea" | "nota"
      crm_entidad_tipo: "lead" | "oportunidad" | "cliente" | "contacto"
      crm_etapa_tipo: "abierta" | "ganada" | "perdida"
      crm_lead_estado:
        | "Nuevo"
        | "Contactado"
        | "Calificado"
        | "Prospecto"
        | "Pendiente de alta"
        | "Descalificado"
        | "Convertido"
      crm_lead_fuente:
        | "Web"
        | "Referido"
        | "Campaña"
        | "Llamada en frío"
        | "Evento"
        | "Otro"
        | "Prospección"
        | "Finkargo"
        | "Broker"
      estado_aprobacion_factura_proveedor:
        | "pendiente"
        | "aprobada"
        | "rechazada"
      estado_comision: "Devengada" | "Liquidada" | "Cancelada" | "Por recuperar"
      estado_conciliacion: "Pendiente" | "Conciliado" | "Ignorado"
      estado_cotizacion:
        | "Borrador"
        | "Solicitada"
        | "Enviada"
        | "Aceptada"
        | "Rechazada"
        | "Vencida"
        | "En operación"
        | "Archivada"
      estado_documento:
        | "Pendiente"
        | "Recibido"
        | "Validado"
        | "No aplica"
        | "Rechazado"
      estado_embarque:
        | "Cotización"
        | "Borrador"
        | "Confirmado"
        | "En Tránsito"
        | "Llegada"
        | "En Proceso"
        | "Por liquidar"
        | "Cerrado"
        | "En Aduana"
        | "Entregado"
        | "Cancelado"
        | "Arribo"
        | "EIR"
      estado_factura:
        | "Borrador"
        | "Por timbrar"
        | "Emitida"
        | "Pagada"
        | "Vencida"
        | "Cancelada"
        | "Parcialmente pagada"
        | "Sustituida"
      estado_hallazgo_revision: "pendiente" | "en_progreso" | "revisado"
      estado_liquidacion: "Pendiente" | "Pagado"
      estado_nota_credito:
        | "Borrador"
        | "Aprobada"
        | "Timbrada"
        | "Aplicada"
        | "Cancelada"
      estado_nota_credito_proveedor:
        | "Borrador"
        | "Aprobada"
        | "Aplicada"
        | "Cancelada"
      estado_proveedor_factura: "Borrador" | "Vigente" | "Pagada" | "Cancelada"
      incoterm:
        | "EXW"
        | "FOB"
        | "CIF"
        | "DAP"
        | "DDP"
        | "FCA"
        | "CFR"
        | "CPT"
        | "CIP"
        | "DAT"
        | "N/A"
        | "FAS"
        | "DPU"
      modo_transporte:
        | "Marítimo"
        | "Aéreo"
        | "Terrestre"
        | "Multimodal"
        | "Almacenaje"
      moneda: "MXN" | "USD" | "EUR"
      motivo_nota_credito:
        | "Descuento"
        | "Error"
        | "Devolucion"
        | "Bonificacion"
        | "Otro"
      motivo_nota_credito_proveedor:
        | "Devolucion"
        | "Bonificacion"
        | "Descuento"
        | "ErrorFacturacion"
        | "Cancelacion"
        | "Otro"
      origen_factura: "proforma" | "manual" | "conversion_proforma"
      origen_proveedor: "Nacional" | "Extranjero"
      subtipo_gasto_operativo:
        | "Renta"
        | "Servicios"
        | "Papeleria"
        | "Software"
        | "Honorarios"
        | "Mantenimiento"
        | "Marketing"
        | "Viaticos"
        | "Otros"
      tipo_contable_categoria:
        | "CostoDirectoEmbarque"
        | "Venta"
        | "Administracion"
      tipo_contacto: "Exportador" | "Importador"
      tipo_evento_tracking:
        | "Zarpe"
        | "Transbordo"
        | "Arribo a Puerto"
        | "Descarga"
        | "Despacho Aduanal"
        | "Liberación"
        | "En Ruta Terrestre"
        | "Entrega"
        | "Demora"
        | "Inspección"
        | "Otro"
        | "Cambio de ETA"
      tipo_nota: "nota" | "cambio_estado" | "documento" | "factura" | "sistema"
      tipo_operacion:
        | "Importación"
        | "Exportación"
        | "Nacional"
        | "Cross Trade"
        | "Intra USA"
      tipo_proveedor:
        | "Naviera"
        | "Aerolínea"
        | "Transportista"
        | "Agente Aduanal"
        | "Agente de Carga"
        | "Aseguradora"
        | "Custodia"
        | "Almacenes"
        | "Acondicionamiento de Carga"
        | "Materiales Peligrosos"
        | "Administrativo"
      tipo_servicio_maritimo: "FCL" | "LCL"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      ambiente_facturapi: ["sandbox", "live"],
      app_role: [
        "admin",
        "operador",
        "viewer",
        "super_admin",
        "cliente",
        "vendedor",
        "admin_org",
        "gerente_operaciones",
        "coordinador_logistico",
        "ejecutivo_pricing",
        "contador",
        "tesorero",
        "customer_service",
        "gerente_visor",
        "gerente_comercial",
        "auxiliar_contable",
        "ejecutivo_cobranza",
        "agente_carga",
        "broker",
      ],
      categoria_proveedor: ["Logistico", "GastoOperativo"],
      crm_actividad_tipo: ["llamada", "email", "reunion", "tarea", "nota"],
      crm_entidad_tipo: ["lead", "oportunidad", "cliente", "contacto"],
      crm_etapa_tipo: ["abierta", "ganada", "perdida"],
      crm_lead_estado: [
        "Nuevo",
        "Contactado",
        "Calificado",
        "Prospecto",
        "Pendiente de alta",
        "Descalificado",
        "Convertido",
      ],
      crm_lead_fuente: [
        "Web",
        "Referido",
        "Campaña",
        "Llamada en frío",
        "Evento",
        "Otro",
        "Prospección",
        "Finkargo",
        "Broker",
      ],
      estado_aprobacion_factura_proveedor: [
        "pendiente",
        "aprobada",
        "rechazada",
      ],
      estado_comision: ["Devengada", "Liquidada", "Cancelada", "Por recuperar"],
      estado_conciliacion: ["Pendiente", "Conciliado", "Ignorado"],
      estado_cotizacion: [
        "Borrador",
        "Solicitada",
        "Enviada",
        "Aceptada",
        "Rechazada",
        "Vencida",
        "En operación",
        "Archivada",
      ],
      estado_documento: [
        "Pendiente",
        "Recibido",
        "Validado",
        "No aplica",
        "Rechazado",
      ],
      estado_embarque: [
        "Cotización",
        "Borrador",
        "Confirmado",
        "En Tránsito",
        "Llegada",
        "En Proceso",
        "Por liquidar",
        "Cerrado",
        "En Aduana",
        "Entregado",
        "Cancelado",
        "Arribo",
        "EIR",
      ],
      estado_factura: [
        "Borrador",
        "Por timbrar",
        "Emitida",
        "Pagada",
        "Vencida",
        "Cancelada",
        "Parcialmente pagada",
        "Sustituida",
      ],
      estado_hallazgo_revision: ["pendiente", "en_progreso", "revisado"],
      estado_liquidacion: ["Pendiente", "Pagado"],
      estado_nota_credito: [
        "Borrador",
        "Aprobada",
        "Timbrada",
        "Aplicada",
        "Cancelada",
      ],
      estado_nota_credito_proveedor: [
        "Borrador",
        "Aprobada",
        "Aplicada",
        "Cancelada",
      ],
      estado_proveedor_factura: ["Borrador", "Vigente", "Pagada", "Cancelada"],
      incoterm: [
        "EXW",
        "FOB",
        "CIF",
        "DAP",
        "DDP",
        "FCA",
        "CFR",
        "CPT",
        "CIP",
        "DAT",
        "N/A",
        "FAS",
        "DPU",
      ],
      modo_transporte: [
        "Marítimo",
        "Aéreo",
        "Terrestre",
        "Multimodal",
        "Almacenaje",
      ],
      moneda: ["MXN", "USD", "EUR"],
      motivo_nota_credito: [
        "Descuento",
        "Error",
        "Devolucion",
        "Bonificacion",
        "Otro",
      ],
      motivo_nota_credito_proveedor: [
        "Devolucion",
        "Bonificacion",
        "Descuento",
        "ErrorFacturacion",
        "Cancelacion",
        "Otro",
      ],
      origen_factura: ["proforma", "manual", "conversion_proforma"],
      origen_proveedor: ["Nacional", "Extranjero"],
      subtipo_gasto_operativo: [
        "Renta",
        "Servicios",
        "Papeleria",
        "Software",
        "Honorarios",
        "Mantenimiento",
        "Marketing",
        "Viaticos",
        "Otros",
      ],
      tipo_contable_categoria: [
        "CostoDirectoEmbarque",
        "Venta",
        "Administracion",
      ],
      tipo_contacto: ["Exportador", "Importador"],
      tipo_evento_tracking: [
        "Zarpe",
        "Transbordo",
        "Arribo a Puerto",
        "Descarga",
        "Despacho Aduanal",
        "Liberación",
        "En Ruta Terrestre",
        "Entrega",
        "Demora",
        "Inspección",
        "Otro",
        "Cambio de ETA",
      ],
      tipo_nota: ["nota", "cambio_estado", "documento", "factura", "sistema"],
      tipo_operacion: [
        "Importación",
        "Exportación",
        "Nacional",
        "Cross Trade",
        "Intra USA",
      ],
      tipo_proveedor: [
        "Naviera",
        "Aerolínea",
        "Transportista",
        "Agente Aduanal",
        "Agente de Carga",
        "Aseguradora",
        "Custodia",
        "Almacenes",
        "Acondicionamiento de Carga",
        "Materiales Peligrosos",
        "Administrativo",
      ],
      tipo_servicio_maritimo: ["FCL", "LCL"],
    },
  },
} as const
