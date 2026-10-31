
import {
  ArrowLeftIcon,
  UserRoundIcon,
} from "lucide-react"

import { Link, useParams } from "@tanstack/react-router"

import { Button } from "@workspace/ui/components/button"

import { ContactDetailsHeader } from "@/components/contacts/details/contact-details-header"
import {
  ContactAboutCard,
  ContactInformationCard,
} from "@/components/contacts/details/contact-information-card"
import {
  ContactActivityCard,
  ContactTasksCard,
} from "@/components/contacts/details/contact-activity-cards"
import { ContactSocialCard } from "@/components/contacts/details/contact-social-card"
import { useCallback, useEffect, useState } from "react"
import { getContact } from "@/lib/legacy-api"

export function ContactDetailsPage() {
  const params = useParams({ from: "/_app/contacts/$contactId" })
  const contactId = params.contactId
  const [contact, setContact] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await getContact({ data: { id: contactId } })
      setContact(res)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [contactId])

  useEffect(() => {
    if (contactId) void load()
  }, [contactId, load])

  if (loading) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3">
        <p className="text-sm text-muted-foreground">Chargement...</p>
      </div>
    )
  }

  if (!contact || error) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3">
        <UserRoundIcon className="size-10 text-muted-foreground" />

        <h2 className="text-lg font-semibold">
          Contact introuvable
        </h2>
        <p className="text-sm text-muted-foreground">
          Ce contact a peut-être été archivé ou n'existe pas.
        </p>

        <Button
          variant="outline"
          render={<Link to="/contacts" />}
        >
          <ArrowLeftIcon className="mr-2 size-4" />
          Retour aux contacts
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      {/* Profile Header */}
      <ContactDetailsHeader contact={contact} />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <ContactActivityCard />
          <ContactTasksCard />
        </div>

        <div className="space-y-4 lg:col-span-1">
          <ContactInformationCard contact={contact} />
          <ContactAboutCard contact={contact} />
          <ContactSocialCard contact={contact} onChanged={() => void load()} />
        </div>
      </div>
    </div>
  )
}
