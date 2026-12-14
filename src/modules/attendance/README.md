# Attendance Module (`src/modules/attendance/`)

## Architectural Placeholder — Offline-First Center QR Attendance

This domain module is gated behind the per-tenant feature flag:
```json
{
  "enable_qr_attendance": false
}
```
in `public.tenants.features`.

### Planned Capabilities (Phase 2 Extension)
1. **Student QR Badge**: Dynamic signed student QR card derived from `(tenant_id, profile.id, study_mode = 'center')`.
2. **Offline-First Assistant Scanner**: IndexedDB scan queue using `Html5Qrcode` / Web BarcodeDetector API so center assistants can scan 300+ students at the classroom door without internet drops, syncing batch records to Supabase once online.
3. **Parent WhatsApp Summary Export**: Automated absence & quiz score export for `profiles.parent_phone`.

