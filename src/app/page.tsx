import { AuthProvider } from "@/components/auth/AuthProvider"
import { GeometryApp } from "@/components/geometry/GeometryApp"

export default function Home() {
  return (
    <AuthProvider>
      <GeometryApp />
    </AuthProvider>
  )
}
