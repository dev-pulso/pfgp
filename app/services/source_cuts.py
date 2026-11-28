"""Cortes privados en memoria; nunca se renuevan durante la navegación."""
from collections import OrderedDict
from copy import deepcopy
from threading import Lock
import secrets


class StaleReportError(ValueError):
    pass


class SourceCuts:
    def __init__(self, capacity=8):
        self.capacity = capacity
        self._cuts = OrderedDict()
        self._lock = Lock()

    def save(self, source, inicio, final, centro_id, received_at):
        identifier = secrets.token_hex(32)
        with self._lock:
            self._cuts[identifier] = ((inicio, final, centro_id), deepcopy(source), received_at)
            while len(self._cuts) > self.capacity:
                self._cuts.popitem(last=False)
        return identifier

    def get(self, identifier, inicio, final, centro_id):
        with self._lock:
            cut = self._cuts.get(identifier)
            if cut is None or cut[0] != (inicio, final, centro_id):
                raise StaleReportError("El corte ya no está disponible. Pulsa Actualizar corte.")
            return cut[1], cut[2]


# shortcut: almacenamiento por proceso, usar un almacén compartido antes de desplegar varios workers.
source_cuts = SourceCuts()
