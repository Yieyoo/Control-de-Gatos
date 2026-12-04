'use client';

import { useState } from 'react';
import {
  formatearMoneda,
  formatearDiaMes,
  finDelDia,
  claveFechaCalendario,
  ocurrenciasDeGastoEnRangos,
  ocurrenciasDesdeCreacion,
} from '@/utils/calculos';
import type { IDashboardResumen, IResumenPeriodo, IMovimientoPeriodo } from '@/types';
import { calcularMontoMensualMSI, gastoNeto } from '@/utils/finanzas';
import {
  CreditCard,
  ChevronUp,
  ChevronDown,
  TrendingUp,
  PiggyBank,
  FileText,
  ShoppingCart,
  Banknote,
  Landmark,
  Eye,
  EyeOff,
  Check,
  X,
  Fuel,
  Pencil,
} from 'lucide-react';

type Vista = 'mes' | 'quincena1' | 'quincena2';

interface ResumenFinancieroProps {
  resumen: IDashboardResumen;
  vista: Vista;
  onCambiarVista: (vista: Vista) => void;
  onActualizar: () => void;
}

const PIN_AHORRO = '1296';
const CORTE_1 = 10;

interface CargoDomiciliadoResumen {
  gastoId: number;
  nombre: string;
  monto: number;
  fecha: Date;
  pagadoAdelantado: boolean;
}

function apartadosMensualidad(compra: {
  cantidad: number;
  devoluciones?: { cantidad: number }[];
  numeroMeses?: number;
  apartadoQuincena1?: number | null;
  apartadoQuincena2?: number | null;
}) {
  const mensualidad = calcularMontoMensualMSI(gastoNeto(compra.cantidad, compra.devoluciones ?? []), compra.numeroMeses ?? 1);
  const quincena1 = compra.apartadoQuincena1 ?? Math.round((mensualidad / 2) * 100) / 100;
  const quincena2 = compra.apartadoQuincena2 ?? Math.round((mensualidad - quincena1) * 100) / 100;
  return { quincena1, quincena2 };
}

function DeudaTarjetasExpandible({
  tarjetas,
  tarjetasDetalle,
  vista,
  periodo,
  onActualizar,
}: {
  tarjetas: IDashboardResumen['deudaTarjetas'];
  tarjetasDetalle: IDashboardResumen['detalleTarjetas'];
  vista: Vista;
  periodo: IResumenPeriodo;
  onActualizar: () => void;
}) {
  const [expandido, setExpandido] = useState(false);
  const [guardandoCargo, setGuardandoCargo] = useState<string | null>(null);
  const { compras, pagos, cargosDomiciliados: gastosDomiciliados } = tarjetasDetalle;

  if (tarjetas.length === 0) return null;


  // Marcar un cargo como pagado mueve `pagadoAdelantadoHasta` a su fecha (lo
  // de antes también queda pagado). Desmarcarlo lo regresa a justo antes de
  // esa fecha, para no despagar los cobros anteriores.
  const togglePagadoCargo = async (c: CargoDomiciliadoResumen) => {
    const clave = `${c.gastoId}|${c.fecha.toISOString()}`;
    setGuardandoCargo(clave);
    try {
      const pagadoAdelantadoHasta = c.pagadoAdelantado
        ? new Date(c.fecha.getTime() - 1).toISOString()
        : c.fecha.toISOString();
      const resp = await fetch(`/api/gastos/domiciliados/${c.gastoId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pagadoAdelantadoHasta }),
      });
      if (!resp.ok) throw new Error('Error al actualizar el cargo');
      onActualizar();
    } catch (err) {
      console.error(err);
    } finally {
      setGuardandoCargo(null);
    }
  };
  // En "Próxima" solo interesa lo que falta pagar (rojo); en "Actual" y "Mes"
  // se ve el panorama completo (lo pagado en gris + lo pendiente en rojo).
  const soloPendientes = vista === 'quincena2';
  // El desglose sigue la vista elegida: la quincena actual, la próxima o el
  // mes completo. Así cada cobro sale solo en la quincena en que cae.
  const rango = {
    inicio: new Date(periodo.inicio),
    fin: finDelDia(new Date(periodo.fin)),
  };
  const enRango = (fecha: Date | string) => {
    const f = new Date(fecha);
    return f >= rango.inicio && f <= rango.fin;
  };

  // Ocurrencias de cargos domiciliados que ya tienen una CompraTarjeta real
  // ligada (confirmadas con monto variable, ej. gasolina) -- ver el filtro
  // de `cargosBase` más abajo.
  const comprasConfirmadasKeys = new Set(
    compras
      .filter((c) => c.gastoDomiciliadoOrigenId != null)
      .map((c) => `${c.gastoDomiciliadoOrigenId}|${claveFechaCalendario(c.fecha)}`)
  );

  // Una mensualidad MSI se cobra cada mes el mismo día de la compra; sale en
  // la quincena en que cae ese día. Regresa la fecha de la mensualidad que
  // cae dentro del rango, o null si ninguna cae ahí.
  const mensualidadEnRango = (c: { fecha: string; numeroMeses?: number | null }): Date | null => {
    const fechaCompra = new Date(c.fecha);
    const mesCompra = fechaCompra.getUTCFullYear() * 12 + fechaCompra.getUTCMonth();
    const dia = fechaCompra.getUTCDate();
    const primerMes = rango.inicio.getUTCFullYear() * 12 + rango.inicio.getUTCMonth();
    const ultimoMes = rango.fin.getUTCFullYear() * 12 + rango.fin.getUTCMonth();
    for (let m = primerMes; m <= ultimoMes; m++) {
      if (m < mesCompra || m >= mesCompra + (c.numeroMeses ?? 1)) continue;
      const año = Math.floor(m / 12);
      const mes = m % 12;
      const ultimoDia = new Date(Date.UTC(año, mes + 1, 0)).getUTCDate();
      const vence = new Date(Date.UTC(año, mes, Math.min(dia, ultimoDia)));
      if (enRango(vence)) return vence;
    }
    return null;
  };
  const mismoMes = (a: Date, b: Date | string) => {
    const f = new Date(b);
    return a.getUTCFullYear() === f.getUTCFullYear() && a.getUTCMonth() === f.getUTCMonth();
  };

  const detalleTarjetas = tarjetas.map((t) => {
        const comprasBase = compras
          .filter((c) => {
            if (c.tarjetaId !== t.id) return false;
            if (c.numeroMeses && c.numeroMeses > 1) return mensualidadEnRango(c) !== null;
            return enRango(c.fecha);
          })
          .map((c) => {
            const netoCompra = gastoNeto(c.cantidad, c.devoluciones ?? []);
            // Un MSI representa solo la mensualidad que cae en este periodo.
            // Los pagos de otras mensualidades no reducen esta cuota.
            const esMSI = !!c.numeroMeses && c.numeroMeses > 1;
            const vence = esMSI ? mensualidadEnRango(c)! : null;
            const delMesDeLaCuota = (fecha: string) => !vence || mismoMes(vence, fecha);
            const neto = esMSI ? calcularMontoMensualMSI(netoCompra, c.numeroMeses!) : netoCompra;
            const pagosDeEstaCompra = pagos.filter((p) => p.compraTarjetaId === c.id);
            const pagadoAcumulado = pagosDeEstaCompra.reduce((s, p) => s + p.cantidad, 0);
            const saldoTotalCompra = Math.max(0, netoCompra - pagadoAcumulado);
            const cuotaVigente = esMSI ? Math.min(neto, saldoTotalCompra + pagosDeEstaCompra
              .filter((p) => delMesDeLaCuota(p.fecha))
              .reduce((s, p) => s + p.cantidad, 0)) : neto;
            const montoPagado = pagosDeEstaCompra
              .filter((p) => !esMSI || delMesDeLaCuota(p.fecha))
              .reduce((s, p) => s + p.cantidad, 0);
            const pagada = saldoTotalCompra <= 0.01 || montoPagado >= cuotaVigente - 0.01;
            const saldoPendiente = Math.max(0, cuotaVigente - montoPagado);
            return { compra: c, montoPagado, neto: cuotaVigente, pagada, saldoPendiente, esMSI };
          });
        const cargosBase: CargoDomiciliadoResumen[] = gastosDomiciliados
          .filter((g) => g.activo && g.tarjetaId === t.id)
          .flatMap((g) => {
            // Si una ocurrencia ya se confirmó con un monto real (ej.
            // gasolina, ver confirmarCargoTarjetaDomiciliado), existe una
            // CompraTarjeta real ligada a ella -- se excluye de lo proyectado
            // aquí porque ya cuenta aparte en `comprasBase`/`comprado`. Sin
            // esto, la misma ocurrencia se contaba dos veces: una vez como
            // compra real y otra como estimado todavía pendiente.
            const ocurrencias = ocurrenciasDesdeCreacion(
              ocurrenciasDeGastoEnRangos(g, [rango], CORTE_1),
              g.fechaCreacion
            ).filter((oc) => !comprasConfirmadasKeys.has(`${g.id}|${claveFechaCalendario(oc.fecha)}`));
            // Un renglón por cobro, con su fecha, para no confundir el cobro
            // ya pagado con el siguiente del mismo cargo.
            return ocurrencias.map((oc) => ({
              gastoId: g.id,
              nombre: g.nombre,
              monto: oc.cantidad,
              fecha: oc.fecha,
              pagadoAdelantado: !!(g.pagadoAdelantadoHasta && new Date(g.pagadoAdelantadoHasta) >= oc.fecha),
            }));
          })
          .sort((a, b) => a.fecha.getTime() - b.fecha.getTime());

        const comprado = comprasBase.reduce((s, c) => s + c.neto, 0);
        const pagado = comprasBase.reduce((s, c) => s + Math.min(c.neto, c.montoPagado), 0) + pagos
          .filter((p) => p.tarjetaId === t.id && !p.compraTarjetaId && enRango(p.fecha))
          .reduce((s, p) => s + p.cantidad, 0);
        const cargosPendientes = cargosBase.filter((c) => !c.pagadoAdelantado).reduce((s, c) => s + c.monto, 0);
        const debeVista = Math.max(0, comprado - pagado) + cargosPendientes;

        const comprasTarjeta = comprasBase.filter((c) => !soloPendientes || !c.pagada);
        comprasTarjeta.sort((a, b) => {
          if (a.pagada !== b.pagada) return a.pagada ? 1 : -1;
          const montoA = a.pagada ? a.neto : a.saldoPendiente;
          const montoB = b.pagada ? b.neto : b.saldoPendiente;
          return montoB - montoA;
        });

        return {
          tarjeta: t,
          debeVista,
          comprasTarjeta,
          cargosDomiciliados: cargosBase.filter((c) => !soloPendientes || !c.pagadoAdelantado),
        };
      });

  const total = detalleTarjetas.reduce((s, d) => s + d.debeVista, 0);

  return (
    <div className="mt-4 pt-3 border-t border-gray-100">
      <button
        type="button"
        onClick={() => setExpandido((v) => !v)}
        className="w-full flex items-center justify-between"
      >
        <span className="flex items-center gap-2 text-sm font-medium text-gray-700">
          <CreditCard className="w-4 h-4 text-gray-500" strokeWidth={1.75} /> Deuda de tarjetas
        </span>
        <span className="flex items-center gap-2">
          <span className="font-bold text-red-600">{formatearMoneda(total)}</span>
          {expandido ? (
            <ChevronUp className="w-4 h-4 text-gray-400" strokeWidth={2} />
          ) : (
            <ChevronDown className="w-4 h-4 text-gray-400" strokeWidth={2} />
          )}
        </span>
      </button>

      {expandido && (
        <div className="mt-3 space-y-4">
          {detalleTarjetas.map(({ tarjeta: t, debeVista, comprasTarjeta, cargosDomiciliados }) => {
              if (comprasTarjeta.length === 0 && cargosDomiciliados.length === 0) {
                return null;
              }

              return (
                <div key={t.id}>
                  <p className="text-xs font-semibold text-gray-500 mb-1.5">
                    {t.nombre} · debes {formatearMoneda(debeVista)}
                  </p>
                  <ul className="space-y-1">
                    {comprasTarjeta.map(({ compra: c, montoPagado, neto, pagada, saldoPendiente, esMSI }) => (
                      <li key={`compra-${c.id}`} className="flex items-center justify-between gap-2 text-sm">
                        <span
                          className={`min-w-0 flex-1 truncate ${
                            pagada ? 'text-gray-400 line-through' : 'text-gray-700'
                          }`}
                        >
                          {c.nombre}
                          {esMSI && (
                            <span className="text-[10px] text-gray-500 ml-1">
                              (mensualidad {formatearMoneda(neto)} de {c.numeroMeses} MSI)
                              {(() => {
                                const apartado = apartadosMensualidad(c);
                                return ` · Q1 ${formatearMoneda(apartado.quincena1)} / Q2 ${formatearMoneda(apartado.quincena2)}`;
                              })()}
                            </span>
                          )}
                          {!pagada && montoPagado > 0 && (
                            <span className="text-[10px] text-green-600 ml-1">
                              (pagado {formatearMoneda(montoPagado)})
                            </span>
                          )}
                        </span>
                        <span className="text-xs text-gray-400 flex-shrink-0">{formatearDiaMes(new Date(c.fecha))}</span>
                        <span
                          className={`font-semibold flex-shrink-0 ${pagada ? 'text-gray-400' : 'text-red-600'}`}
                        >
                          {formatearMoneda(pagada ? neto : saldoPendiente)}
                        </span>
                      </li>
                    ))}
                    {cargosDomiciliados.map((c) => {
                      const clave = `${c.gastoId}|${c.fecha.toISOString()}`;
                      return (
                        <li key={`cargo-${clave}`} className="flex items-center justify-between gap-2 text-sm">
                          <span
                            className={`min-w-0 flex-1 truncate ${
                              c.pagadoAdelantado ? 'text-gray-400 line-through' : 'text-gray-700'
                            }`}
                          >
                            {c.nombre}
                          </span>
                          <span className="text-xs text-gray-400 flex-shrink-0">{formatearDiaMes(c.fecha)}</span>
                          <span className={`font-semibold flex-shrink-0 ${c.pagadoAdelantado ? 'text-gray-400' : 'text-red-600'}`}>
                            {formatearMoneda(c.monto)}
                          </span>
                          <input
                            type="checkbox"
                            checked={c.pagadoAdelantado}
                            disabled={guardandoCargo === clave}
                            onChange={() => togglePagadoCargo(c)}
                            aria-label={`Marcar ${c.nombre} del ${formatearDiaMes(c.fecha)} como pagado`}
                            className="w-4 h-4 flex-shrink-0"
                          />
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          <p className="text-[11px] text-gray-400">
            {soloPendientes
              ? 'En rojo lo que falta pagar. Cambia a "Actual" o "Mes" para ver también lo ya pagado.'
              : 'En rojo lo que falta pagar, en gris lo que ya marcaste como pagado.'}
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Gastos domiciliados de este periodo (en efectivo o de tarjeta, ej.
 * gasolina) que varían de monto cada vez -- se quedan siempre en la lista
 * (no desaparecen al confirmarlos, solo cambian a gris) para llevar el
 * control de todos, pendientes y ya pagados. Un lápiz edita el monto real
 * antes de confirmar; la palomita confirma con el estimado. En gasolina de
 * tarjeta también registra el pago desde disponible.
 */
function GastosDomiciliados({
  items,
  onActualizar,
}: {
  items: IMovimientoPeriodo[];
  onActualizar: () => void;
}) {
  const [editando, setEditando] = useState<string | null>(null);
  const [monto, setMonto] = useState('');
  const [enviando, setEnviando] = useState<string | null>(null);

  if (items.length === 0) return null;

  const claveDe = (m: IMovimientoPeriodo) => `${m.gastoDomiciliadoId}-${m.fecha}`;

  const confirmar = async (m: IMovimientoPeriodo, montoReal?: string) => {
    const clave = claveDe(m);
    setEnviando(clave);
    try {
      const resp = await fetch(`/api/gastos/domiciliados/${m.gastoDomiciliadoId}/confirmar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fecha: m.fecha, monto: montoReal, pagarDesdeDisponible: !!m.credito }),
      });
      if (!resp.ok) throw new Error('Error al confirmar');
      setEditando(null);
      onActualizar();
    } catch (err) {
      console.error(err);
    } finally {
      setEnviando(null);
    }
  };

  const deshacer = async (m: IMovimientoPeriodo) => {
    const clave = claveDe(m);
    setEnviando(clave);
    try {
      const resp = await fetch(`/api/gastos/domiciliados/${m.gastoDomiciliadoId}/confirmar`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fecha: m.fecha }),
      });
      if (!resp.ok) throw new Error('Error al deshacer');
      onActualizar();
    } catch (err) {
      console.error(err);
    } finally {
      setEnviando(null);
    }
  };

  return (
    <div className="mt-4 pt-3 border-t border-gray-100">
      <p className="flex items-center gap-2 text-sm font-medium text-gray-700 mb-2">
        <Fuel className="w-4 h-4 text-gray-500" strokeWidth={1.75} /> Gasolina
      </p>
      <ul className="space-y-1.5">
        {items.map((m) => {
          const clave = claveDe(m);
          return (
            <li key={clave}>
              <div className="flex items-center justify-between gap-2 text-sm">
                <span
                  className={`min-w-0 flex-1 truncate inline-flex items-center gap-1 ${
                    m.pagado ? 'text-gray-400 line-through' : 'text-gray-700'
                  }`}
                >
                  <span className="truncate">{m.nombre}</span>
                  {m.credito && <CreditCard className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={1.75} />}
                </span>
                <span className={`flex-shrink-0 ${m.pagado ? 'text-gray-400' : 'text-red-600 font-semibold'}`}>
                  {m.pagado ? formatearMoneda(m.cantidad) : `aprox ${formatearMoneda(m.cantidad)}`}
                </span>
                {!m.pagado && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditando(clave);
                      setMonto(String(m.cantidad));
                    }}
                    disabled={enviando === clave}
                    title="Editar el monto real antes de confirmar"
                    className="text-gray-400 hover:text-gray-600 flex-shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                )}
                <input
                  type="checkbox"
                  checked={m.pagado}
                  disabled={enviando === clave}
                  onChange={() => (m.pagado ? deshacer(m) : confirmar(m))}
                  title={m.pagado
                    ? m.credito
                      ? 'Deshacer confirmación y pago; devolver el cargo al pendiente'
                      : 'Ya cobrado -- destildar para deshacer'
                    : m.credito
                      ? 'Confirmar el monto y pagarlo desde disponible'
                      : 'Confirmar que se cobró con el estimado'}
                  className="w-4 h-4 flex-shrink-0"
                />
              </div>
              {m.credito && (
                <p className="pl-1 text-[10px] text-blue-700">
                  {m.pagado ? 'Pagado desde disponible' : 'Al confirmar, se paga desde disponible'}
                </p>
              )}
              {editando === clave && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    confirmar(m, monto);
                  }}
                  className="flex items-center gap-2 bg-gray-50 rounded-lg p-2 mt-1"
                >
                  <span className="text-xs text-gray-500">¿Cuánto fue?</span>
                  <input
                    type="number"
                    autoFocus
                    value={monto}
                    onChange={(e) => setMonto(e.target.value)}
                    required
                    step="0.01"
                    min="0.01"
                    className="border border-gray-300 rounded px-2 py-1 text-sm w-24"
                  />
                  <button
                    type="submit"
                    disabled={enviando === clave}
                    className="bg-green-600 text-white px-2.5 py-1 rounded text-sm hover:bg-green-700 disabled:opacity-50"
                  >
                    Confirmar
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditando(null)}
                    className="bg-gray-400 text-white px-2.5 py-1 rounded text-sm hover:bg-gray-500"
                  >
                    Cancelar
                  </button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type TileClave = 'ingresos' | 'ahorro' | 'gastosFijos' | 'gastosVariables';

export function ResumenFinanciero({ resumen, vista, onCambiarVista, onActualizar }: ResumenFinancieroProps) {
  // Ingresos y ahorro empiezan ocultos siempre que se abre la app; un solo
  // ojo junto a "Resumen" los destapa a todos (Ingresos, Ahorro del periodo y
  // Ahorro e inversión) de una vez, protegido con el mismo PIN.
  const [ocultarSensibles, setOcultarSensibles] = useState(true);
  const [pidiendoPin, setPidiendoPin] = useState(false);
  const [pin, setPin] = useState('');
  const [pinIncorrecto, setPinIncorrecto] = useState(false);
  const [tileAbierto, setTileAbierto] = useState<TileClave | null>(null);
  const p: IResumenPeriodo = resumen.periodos[vista];

  // Mismo desglose que ya arma `movimientos` para el periodo, solo separado
  // por qué tile lo cuenta -- gastos fijos son domiciliados (efectivo o
  // tarjeta); gastos variables es todo lo demás manual, uno-a-la-vez.
  const gastosFijosItems = p.movimientos.filter(
    (m) => m.tipo === 'gasto' && (m.gastoDomiciliadoId != null || m.credito)
  );
  const gastosVariablesItems = p.movimientos.filter(
    (m) => m.tipo === 'gasto' && m.gastoDomiciliadoId == null && !m.credito
  );
  const ahorroItems = p.movimientos.filter((m) => m.tipo === 'ahorro');
  // Panel dedicado solo a Gasolina (no a todos los domiciliados) -- los demás
  // (Claude, Plan Telcel, etc.) son cargos fijos que ya se manejan bien con
  // el checkbox simple de /tarjetas, sin necesitar este panel aparte.
  const gastosGasolinaItems = gastosFijosItems.filter((m) => m.nombre === 'Gasolina');

  const abrirPromptPin = () => {
    setPin('');
    setPinIncorrecto(false);
    setPidiendoPin(true);
  };

  const ocultarDeNuevo = () => {
    setOcultarSensibles(true);
    setPidiendoPin(false);
    setPin('');
  };

  const handleSubmitPin = (e: React.FormEvent) => {
    e.preventDefault();
    if (pin === PIN_AHORRO) {
      setOcultarSensibles(false);
      setPidiendoPin(false);
      setPin('');
      setPinIncorrecto(false);
    } else {
      setPinIncorrecto(true);
      setPin('');
    }
  };

  const tarjetas = [
    {
      clave: 'ingresos' as TileClave,
      titulo: 'Ingresos',
      cantidad: p.ingresos,
      badge: 'bg-blue-100 text-blue-700',
      icono: TrendingUp,
      sensible: true,
    },
    {
      clave: 'ahorro' as TileClave,
      titulo: 'Ahorro',
      cantidad: p.ahorroDelMes,
      subtitulo: p.ahorroDelMesPendiente > 0 ? `+${formatearMoneda(p.ahorroDelMesPendiente)} pendiente` : undefined,
      badge: 'bg-violet-100 text-violet-700',
      icono: PiggyBank,
      sensible: false,
    },
    {
      clave: 'gastosFijos' as TileClave,
      titulo: 'Gastos fijos',
      cantidad: p.gastosFijos,
      subtitulo: p.gastosFijosPendiente > 0 ? `+${formatearMoneda(p.gastosFijosPendiente)} pendiente` : undefined,
      badge: 'bg-orange-100 text-orange-700',
      icono: FileText,
      sensible: false,
    },
    {
      clave: 'gastosVariables' as TileClave,
      titulo: 'Gastos variables',
      cantidad: p.gastosVariables,
      badge: 'bg-pink-100 text-pink-700',
      icono: ShoppingCart,
      sensible: false,
    },
  ];

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
      <div className="flex items-center justify-between gap-3 mb-1">
        <div className="flex items-center gap-1.5">
          <h2 className="text-lg font-bold text-gray-900">Resumen</h2>
          <button
            type="button"
            onClick={ocultarSensibles ? abrirPromptPin : ocultarDeNuevo}
            aria-label={ocultarSensibles ? 'Mostrar ingresos y ahorro e inversión' : 'Ocultar ingresos y ahorro e inversión'}
            title={ocultarSensibles ? 'Mostrar ingresos y ahorro e inversión' : 'Ocultar ingresos y ahorro e inversión'}
            className="text-gray-400 hover:text-gray-600"
          >
            {ocultarSensibles ? (
              <EyeOff className="w-4 h-4" strokeWidth={1.75} />
            ) : (
              <Eye className="w-4 h-4" strokeWidth={1.75} />
            )}
          </button>
        </div>
        <div className="flex bg-gray-100 rounded-lg p-0.5 text-xs font-medium flex-shrink-0">
          {(['quincena1', 'quincena2', 'mes'] as const).map((opcion) => (
            <button
              key={opcion}
              onClick={() => onCambiarVista(opcion)}
              className={`px-2.5 py-1.5 rounded-md transition-colors ${
                vista === opcion ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'
              }`}
            >
              {opcion === 'mes' ? 'Mes' : opcion === 'quincena1' ? 'Actual' : 'Próxima'}
            </button>
          ))}
        </div>
      </div>

      {pidiendoPin && (
        <form onSubmit={handleSubmitPin} className="mb-3">
          <div className="flex gap-1.5">
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              placeholder="PIN para ver ingresos y ahorro e inversión"
              value={pin}
              onChange={(e) => {
                setPin(e.target.value);
                setPinIncorrecto(false);
              }}
              className={`min-w-0 flex-1 border rounded px-2 py-1.5 text-sm ${
                pinIncorrecto ? 'border-red-400' : 'border-gray-300'
              }`}
            />
            <button
              type="submit"
              className="flex-shrink-0 bg-blue-600 text-white text-sm font-medium px-2.5 rounded hover:bg-blue-700 flex items-center justify-center"
            >
              <Check className="w-4 h-4" strokeWidth={2.5} />
            </button>
            <button
              type="button"
              onClick={() => setPidiendoPin(false)}
              aria-label="Cancelar"
              className="flex-shrink-0 text-gray-400 hover:text-gray-600 px-1"
            >
              <X className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </div>
          {pinIncorrecto && <p className="text-[11px] text-red-600 mt-1">PIN incorrecto</p>}
        </form>
      )}

      <p className="text-xs text-gray-500 mb-4">{p.rangoTexto}</p>

      <div className="grid grid-cols-2 gap-4 mb-5">
        {tarjetas.map((tarjeta) => {
          const oculto = tarjeta.sensible && ocultarSensibles;
          return (
            <button
              key={tarjeta.titulo}
              type="button"
              onClick={() => !oculto && setTileAbierto(tarjeta.clave)}
              disabled={oculto}
              className="flex items-start gap-3 text-left rounded-lg p-1 -m-1 active:bg-gray-50 disabled:active:bg-transparent"
            >
              <div className={`w-10 h-10 rounded-xl ${tarjeta.badge} flex items-center justify-center flex-shrink-0`}>
                <tarjeta.icono className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div className="min-w-0">
                <p className="text-xs text-gray-500 leading-tight">{tarjeta.titulo}</p>
                <p className="text-sm sm:text-lg font-bold text-gray-900 leading-tight">
                  {oculto ? '•••••' : formatearMoneda(tarjeta.cantidad)}
                </p>
                {tarjeta.subtitulo && (
                  <p className="text-xs text-amber-600 leading-tight">{oculto ? '••••' : tarjeta.subtitulo}</p>
                )}
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-green-50 p-4">
          <div className="flex items-center gap-2 mb-1">
            <Banknote className="w-5 h-5 text-green-700" strokeWidth={1.75} />
            <p className="text-xs font-medium text-green-800">Dinero disponible</p>
          </div>

          <p className="text-base sm:text-xl font-bold text-green-700 leading-tight">
            {formatearMoneda(p.dineroDisponible)}
          </p>
          <div className="mt-2 pt-2 border-t border-green-200">
            <p className="text-xs font-medium text-green-800">Dinero real</p>
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <p
                className={`text-sm sm:text-base font-bold leading-tight ${
                  p.dineroReal < 0 ? 'text-red-600' : 'text-green-700'
                }`}
              >
                {formatearMoneda(p.dineroReal)}
              </p>
              {!!p.extra && p.extra > 0 && (
                <span
                  className="text-[11px] font-semibold text-emerald-600"
                  title="Sobrante de la quincena anterior que todavía no gastas"
                >
                  +{formatearMoneda(p.extra)} extra
                </span>
              )}
            </div>
            <p className="text-[11px] text-green-800/60 leading-tight">con pendientes ya liquidados</p>
          </div>
        </div>

        <div className="rounded-xl bg-blue-50 p-4">
          <div className="flex items-center gap-2 mb-1">
            <Landmark className="w-5 h-5 text-blue-700" strokeWidth={1.75} />
            <p className="text-xs font-medium text-blue-800">Ahorro e inversión</p>
          </div>

          <p className="text-base sm:text-xl font-bold text-blue-700 leading-tight">
            {ocultarSensibles ? '•••••••' : formatearMoneda(resumen.ahorroTotal)}
          </p>
          {resumen.ahorrosLugares.length > 0 && (
            <div className="mt-2 pt-2 border-t border-blue-200 space-y-0.5">
              {resumen.ahorrosLugares.map((ahorro) => (
                <div key={ahorro.id} className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-blue-800/70 truncate">{ahorro.nombre}</span>
                  <span className="text-[11px] font-semibold text-blue-800 flex-shrink-0">
                    {ocultarSensibles ? '•••' : formatearMoneda(ahorro.saldoActual)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <DeudaTarjetasExpandible
        tarjetas={resumen.deudaTarjetas}
        tarjetasDetalle={resumen.detalleTarjetas}
        vista={vista}
        periodo={p}
        onActualizar={onActualizar}
      />
      <GastosDomiciliados items={gastosGasolinaItems} onActualizar={onActualizar} />

      {tileAbierto && (
        <div className="fixed inset-0 z-30" role="dialog" aria-modal="true">
          <button
            type="button"
            aria-label="Cerrar"
            onClick={() => setTileAbierto(null)}
            className="absolute inset-0 bg-black/40"
          />
          <div className="absolute bottom-0 left-0 right-0 max-h-[75vh] flex flex-col bg-white rounded-t-2xl p-5 pb-6 shadow-lg">
            <div className="w-10 h-1 bg-gray-300 rounded-full mx-auto mb-4 flex-shrink-0" />
            {(() => {
              const tarjeta = tarjetas.find((t) => t.clave === tileAbierto)!;
              const items =
                tileAbierto === 'ingresos'
                  ? p.ingresosDetalle
                  : tileAbierto === 'ahorro'
                    ? ahorroItems
                    : tileAbierto === 'gastosFijos'
                      ? gastosFijosItems
                      : gastosVariablesItems;

              return (
                <>
                  <div className="flex items-start justify-between gap-3 mb-1 flex-shrink-0">
                    <div>
                      <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                        <tarjeta.icono className="w-5 h-5 text-gray-700" strokeWidth={1.75} /> {tarjeta.titulo}
                      </h3>
                      <p className="text-sm text-gray-500 mt-0.5">{formatearMoneda(tarjeta.cantidad)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTileAbierto(null)}
                      aria-label="Cerrar"
                      className="text-gray-400 hover:text-gray-600 flex-shrink-0"
                    >
                      <X className="w-5 h-5" strokeWidth={2} />
                    </button>
                  </div>

                  <div className="overflow-y-auto mt-3 -mx-1 px-1">
                    {items.length === 0 ? (
                      <p className="text-sm text-gray-500 py-4">Nada registrado aquí en este periodo.</p>
                    ) : tileAbierto === 'ingresos' ? (
                      <ul className="divide-y divide-gray-100">
                        {(items as { nombre: string; cantidad: number }[]).map((item, i) => (
                          <li key={i} className="py-2.5 flex items-center gap-3">
                            <p className="min-w-0 flex-1 text-sm text-gray-900 truncate">{item.nombre}</p>
                            <p className="text-sm font-semibold text-gray-900 flex-shrink-0 tabular-nums">
                              {formatearMoneda(item.cantidad)}
                            </p>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <ul className="divide-y divide-gray-100">
                        {(items as IMovimientoPeriodo[]).map((m, i) => (
                          <li key={i} className="py-2.5 flex items-center gap-3">
                            {tileAbierto !== 'ahorro' && (
                              <span
                                className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                                style={{ backgroundColor: m.categoriaColor ?? '#e34948' }}
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className={`text-sm truncate ${m.pagado ? 'text-gray-400' : 'text-gray-900'}`}>
                                {m.nombre}
                                {m.obligatorio === false && (
                                  <span className="ml-1.5 text-[10px] font-semibold text-amber-700 bg-amber-100 rounded-full px-1.5 py-0.5 align-middle">
                                    Opcional
                                  </span>
                                )}
                              </p>
                              <p className="text-xs text-gray-400">
                                {formatearDiaMes(new Date(m.fecha))} · {m.pagado ? 'confirmado' : 'pendiente'}
                              </p>
                            </div>
                            <p
                              className={`text-sm font-semibold flex-shrink-0 tabular-nums ${
                                m.pagado ? 'text-gray-400' : tileAbierto === 'ahorro' ? 'text-blue-600' : 'text-red-600'
                              }`}
                            >
                              {formatearMoneda(m.cantidad)}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
