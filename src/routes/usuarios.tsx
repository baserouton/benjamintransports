import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { KeyRound } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { useI18n } from "@/lib/i18n";
import { canManageUsers, useStore } from "@/lib/data-store";
import { useCurrentUser } from "@/lib/current-user";
import { updateUserPasswordFn } from "@/server/functions/store.functions";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { UserAccount } from "@/domain/models";

export const Route = createFileRoute("/usuarios")({
  head: () => ({
    meta: [
      { title: "Usuários — Locadora Admin" },
      { name: "description", content: "Contas de acesso da equipe com acesso total." },
      { property: "og:title", content: "Usuários — Locadora Admin" },
      { property: "og:description", content: "Gestão de usuários e permissões." },
    ],
  }),
  component: UsersPage,
});

function UsersPage() {
  const { t } = useI18n();
  const { user } = useCurrentUser();
  const s = useStore();
  const canChangePasswords = canManageUsers(user?.login);
  const [target, setTarget] = useState<UserAccount | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);

  const closeDialog = () => {
    setTarget(null);
    setPassword("");
    setConfirm("");
  };

  const savePassword = async () => {
    if (!target) return;
    if (password.length < 6) {
      toast.error(t("passwordMinLength"));
      return;
    }
    if (password !== confirm) {
      toast.error(t("passwordMismatch"));
      return;
    }
    setSaving(true);
    try {
      await updateUserPasswordFn({ data: { userId: target.id, password } });
      toast.success(`${t("passwordUpdated")} · ${target.login}`);
      closeDialog();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("password"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader title={t("users")} description={`${s.users.length} contas ativas · ${t("fullAccess")}`} />
      <Card>
        <CardContent className="pt-6">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Login</TableHead>
                <TableHead>{t("name")}</TableHead>
                <TableHead>{t("email")}</TableHead>
                <TableHead>{t("role")}</TableHead>
                <TableHead>{t("status")}</TableHead>
                {canChangePasswords && <TableHead className="text-right">{t("password")}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {s.users.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="font-mono text-xs">{u.login}</TableCell>
                  <TableCell className="font-medium">{u.nome}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{u.email}</TableCell>
                  <TableCell>
                    <Badge>{t("fullAccess")}</Badge>
                  </TableCell>
                  <TableCell>
                    {u.ativo ? <Badge variant="secondary">Ativo</Badge> : <Badge variant="outline">Inativo</Badge>}
                  </TableCell>
                  {canChangePasswords && (
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setPassword("");
                          setConfirm("");
                          setTarget(u);
                        }}
                      >
                        <KeyRound className="h-4 w-4 mr-1" />
                        {t("changePassword")}
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={Boolean(target)} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("changePassword")}
              {target ? ` · ${target.login}` : ""}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="new-password">{t("newPassword")}</Label>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm-password">{t("confirmPassword")}</Label>
              <Input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void savePassword();
                }}
              />
            </div>
            <p className="text-xs text-muted-foreground">{t("passwordMinLength")}</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeDialog}>
              {t("cancel")}
            </Button>
            <Button onClick={() => void savePassword()} disabled={saving}>
              {saving ? "…" : t("save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
