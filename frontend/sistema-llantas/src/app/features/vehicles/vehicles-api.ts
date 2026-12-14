import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Page } from '../../core/models/api.models';
export interface VehicleSummary {
  id: string;
  numeroInterno: string;
  placa: string;
  tipo: string;
  centroId: string;
  centro: string;
  configuracion: string | null;
  estado: string;
  kilometraje: number | null;
  ejes: number;
  posiciones: number;
  posicionesCubiertas: number;
  alertas: number;
  ultimaInspeccion: string | null;
  porcentajeCompletitud: number | null;
  rowVersion: string;
  sGrupoOperativo: string | null;
}
export interface VehiclePosition {
  id: string;
  codigo: string;
  lado: string;
  ubicacion: string;
  orden: number;
  llantaId: string | null;
  llantaCodigo: string | null;
  llantaSerial: string | null;
  marcaReferencia: string | null;
  dimension: string | null;
  estadoLlanta: string | null;
  profundidadActual: number | null;
  kilometrajeLlanta: number | null;
  kilometrajeMontaje: number | null;
  ultimaInspeccion: string | null;
  reencauches: number;
  reparaciones: number;
  atencion: string;
}
export interface VehicleAxle {
  id: string;
  numero: number;
  orden: number;
  nombre: string;
  tipoEje: string;
  posiciones: VehiclePosition[];
}
export interface VehicleDetail {
  id: string;
  numeroInterno: string;
  placa: string;
  tipo: string;
  centroId: string;
  centro: string;
  configuracionVehiculoId: string | null;
  configuracion: string | null;
  estado: string;
  kilometraje: number | null;
  ejes: VehicleAxle[];
  historial: {
    id: string;
    llantaCodigo: string;
    posicion: string;
    fechaInicio: string;
    fechaFin: string | null;
    esActiva: boolean;
  }[];
  inspecciones: {
    id: string;
    fecha: string;
    tecnico: string;
    posicion: string;
    llanta: string | null;
    profundidades: string;
    estado: string;
    alertas: number;
  }[];
  movimientos: {
    id: string;
    fecha: string;
    tipo: string;
    usuario: string;
    llanta: string;
    origen: string | null;
    destino: string | null;
    kilometraje: number | null;
  }[];
  eventos: { fecha: string; tipo: string; descripcion: string; usuario: string }[];
  alertasActivas: number;
  inspeccionesVencidas: number;
  ultimaInspeccion: string | null;
  rowVersion: string;
  sGrupoOperativo: string | null;
}
export interface VehicleConfiguration {
  id: string;
  codigo: string;
  nombre: string;
  tipoVehiculo: string;
  activo: boolean;
  ejes: {
    orden: number;
    nombre: string;
    tipoEje: string;
    posiciones: { codigo: string; lado: string; ubicacion: string; orden: number }[];
  }[];
}
export type VehicleConfigurationInput = Omit<VehicleConfiguration, 'id' | 'activo'>;
export interface VehicleInput {
  numeroInterno: string;
  placa: string;
  tipo: string;
  centroId: string;
  configuracionVehiculoId: string | null;
  kilometraje: number | null;
  estado: string;
  rowVersion?: string;
}
@Injectable({ providedIn: 'root' })
export class VehiclesApi {
  private readonly http = inject(HttpClient);
  list(search = '', grupoOperativo = '', centroId = '', pageNumber = 1, pageSize = 10) {
    let params = new HttpParams()
      .set('pageSize', pageSize)
      .set('pageNumber', pageNumber)
      .set('search', search);
    if (grupoOperativo) params = params.set('grupoOperativo', grupoOperativo);
    if (centroId) params = params.set('centroId', centroId);
    return this.http.get<Page<VehicleSummary>>('/api/vehiculos', { params });
  }
  get(id: string) {
    return this.http.get<VehicleDetail>(`/api/vehiculos/${id}`);
  }
  configurations() {
    return this.http.get<VehicleConfiguration[]>('/api/vehiculos/configuraciones');
  }
  createConfiguration(input: VehicleConfigurationInput) {
    return this.http.post<VehicleConfiguration>('/api/vehiculos/configuraciones', input);
  }
  create(input: VehicleInput) {
    return this.http.post<VehicleDetail>('/api/vehiculos', input);
  }
  update(id: string, input: VehicleInput) {
    return this.http.put<VehicleDetail>(`/api/vehiculos/${id}`, input);
  }
}
