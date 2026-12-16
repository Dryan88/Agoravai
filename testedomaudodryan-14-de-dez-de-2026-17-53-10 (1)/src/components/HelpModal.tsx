import { useEffect } from 'react';
import { X, CheckCircle2, Layers, RotateCcw, Building2, Settings } from 'lucide-react';
import { TeamMember, WorkspaceSettings } from '../types';
import { canManageSettings } from '../utils/workflow';

interface HelpModalProps {
  settings: WorkspaceSettings;
  activeUser: TeamMember;
  onClose: () => void;
  onOpenSettings: () => void;
}

export function HelpModal({ settings, activeUser, onClose, onOpenSettings }: HelpModalProps) {
  const isAdm = canManageSettings(activeUser);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-modal-title"
    >
      <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 id="help-modal-title" className="text-base font-bold text-slate-900">
            Como usar o Painel · {settings.companyName}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
            aria-label="Fechar guia"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs text-slate-600 leading-relaxed">
          <div className="flex gap-3">
            <Layers className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-slate-900">
                1. Pedido direto para {settings.designTeamName}
              </h3>
              <p className="mt-0.5">
                Use <strong>+ Pedir peça</strong> para registrar briefing, canal, prazo e ordem de aprovação. A solicitação aparece imediatamente na fila de {settings.designTeamName}.
              </p>
            </div>
          </div>

          <div className="flex gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-slate-900">2. Aprovação em sequência</h3>
              <p className="mt-0.5">
                Cada peça segue a fila definida (ex.: 1º Aprovador → 2º Aprovador · final). Quando chega a sua vez, o cartão recebe destaque âmbar com o aviso <strong>Sua vez de aprovar</strong>.
              </p>
            </div>
          </div>

          <div className="flex gap-3">
            <RotateCcw className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-slate-900">3. Ajustes sem retrabalho</h3>
              <p className="mt-0.5">
                Ao pedir ajuste, o comentário vai direto para a <strong>Fila de {settings.designTeamName}</strong> mantendo todas as versões anteriores (v1, v2...) e o histórico completo preservado.
              </p>
            </div>
          </div>

          <div className="flex gap-3">
            <Building2 className="w-5 h-5 text-violet-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-slate-900">4. Painel da {settings.agencyName}</h3>
              <p className="mt-0.5">
                A {settings.agencyShortName} aprova ou pede ajustes nas peças encaminhadas e também envia criativos próprios para {settings.internalSectorName} validar no mesmo painel.
              </p>
            </div>
          </div>

          <div className="flex gap-3 pt-2 border-t border-slate-100">
            <Settings className="w-5 h-5 text-slate-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-slate-900">5. Personalizar empresa e agentes</h3>
              <p className="mt-0.5">
                Você pode alterar nome da empresa, marca, cores, setores e renomear ou adicionar aprovadores a qualquer momento em <strong>Empresa &amp; Equipe</strong>.
              </p>
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
          {isAdm ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              className="px-3.5 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-xl"
            >
              Editar empresa e agentes
            </button>
          ) : (
            <span className="text-[11px] text-slate-500">
              Configurações restritas ao ADM
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl"
          >
            Entendi
          </button>
        </div>
      </div>
    </div>
  );
}
