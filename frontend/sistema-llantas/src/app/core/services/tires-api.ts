import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { CatalogItem, Page, Tire, TireDetail, TireInput, TireMetrics } from '../models/api.models';
import { CatalogsApi } from './catalogs-api';
import { VehicleDetail, VehicleSummary } from '../../features/vehicles/vehicles-api';

@Injectable({providedIn:'root'})
export class TiresApi {
  private readonly http=inject(HttpClient);
  private readonly catalogsApi=inject(CatalogsApi);

  list(pageNumber=1,search='',sortBy='codigo',filters:Record<string,unknown>={}):Observable<Page<Tire>>{
    let params=new HttpParams().set('pageNumber',pageNumber).set('pageSize',20).set('search',search).set('sortBy',sortBy);
    params=this.withFilters(params,filters);
    return this.http.get<Page<Tire>>('/api/llantas',{params});
  }
  metrics(search='',filters:Record<string,unknown>={}){let params=this.withFilters(new HttpParams().set('search',search),filters);return this.http.get<TireMetrics>('/api/llantas/metricas',{params})}
  export(search:string,sortBy:string,format:'csv'|'xlsx',filters:Record<string,unknown>={}){let params=new HttpParams().set('search',search).set('sortBy',sortBy).set('formato',format);params=this.withFilters(params,filters);return this.http.get('/api/llantas/exportar',{params,responseType:'blob',observe:'response'});}
  private withFilters(params:HttpParams,filters:Record<string,unknown>){for(const key of ['centroIds','estados','marcaIds','referenciaIds','dimensionIds','tipoLlantaIds','reencauches']){const values=filters[key] as string[]|undefined;if(values?.length)params=params.set(key,values.join(','))}for(const key of ['tieneReencauches','tieneReparaciones','requiereAtencion','activo']){const values=filters[key] as string[]|undefined;if(values?.length===1)params=params.set(key,values[0])}for(const key of ['profundidadMin','profundidadMax','vehiculo','kilometrajeMin','kilometrajeMax','inspeccionDesde','inspeccionHasta'])if(filters[key]!==''&&filters[key]!=null)params=params.set(key,String(filters[key]));return params}
  create(value:TireInput){return this.http.post<Tire>('/api/llantas',value);}
  update(id:string,value:TireInput){return this.http.put<Tire>(`/api/llantas/${id}`,value);}
  setActive(id:string,activo:boolean){return this.http.patch<void>(`/api/llantas/${id}/estado`,{activo});}
  history(id:string){return this.http.get<TireDetail>(`/api/llantas/${id}/historial`);}
  transfer(id:string,centroDestinoId:string,motivo:string,observaciones:string){return this.http.post<void>(`/api/llantas/${id}/traslados`,{centroDestinoId,motivo,observaciones:observaciones||null});}
  vehicles(centroId:string){return this.http.get<Page<VehicleSummary>>('/api/vehiculos',{params:{centroId,activo:true,pageSize:1000}});}
  vehicle(id:string){return this.http.get<VehicleDetail>(`/api/vehiculos/${id}`);}
  catalog(type:string):Observable<Page<CatalogItem>>{
    return this.catalogsApi.all(type,true).pipe(map(items=>({items,pageNumber:1,pageSize:items.length,totalItems:items.length,totalPages:1})));
  }
}
